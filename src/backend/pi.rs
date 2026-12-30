use super::{
    Backend, BackendCapabilities, BackendRequest, BackendResponse, Patch, TokenUsage, ToolCall,
};
use crate::cancellation::CancellationToken;
use crate::policy;
use crate::redact::Redactor;
use crate::verifier::{read_pipe, wait_and_read};
use serde_json::Value;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PiConfig {
    pub binary: PathBuf,
    pub timeout_ms: u64,
    pub allow_inner_tools: bool,
    pub allowed_tools: Vec<String>,
    pub provider: Option<String>,
    pub model: Option<String>,
}

impl Default for PiConfig {
    fn default() -> Self {
        Self {
            binary: PathBuf::from("pi"),
            timeout_ms: 30_000,
            allow_inner_tools: false,
            allowed_tools: vec!["read".to_string(), "write".to_string()],
            provider: None,
            model: None,
        }
    }
}

impl PiConfig {
    pub fn validate(&self) -> Result<(), String> {
        if self.binary.as_os_str().is_empty() {
            return Err("Pi binary path is required".to_string());
        }
        if self.timeout_ms == 0 {
            return Err("Pi timeout must be greater than zero".to_string());
        }
        if self.allow_inner_tools {
            if self.allowed_tools.is_empty() {
                return Err("Pi inner tools require an explicit read/write allowlist".to_string());
            }
            if self
                .allowed_tools
                .iter()
                .any(|tool| tool != "read" && tool != "write")
            {
                return Err("Pi inner tools are restricted to read and write".to_string());
            }
        }
        for value in [&self.provider, &self.model] {
            if value.as_deref().is_some_and(|item| item.trim().is_empty()) {
                return Err("Pi provider and model must not be empty".to_string());
            }
        }
        Ok(())
    }
}

pub trait PiTransport {
    fn run(
        &mut self,
        config: &PiConfig,
        request: &BackendRequest,
        cancellation: &CancellationToken,
    ) -> Result<String, String>;
}

pub struct PiBackend {
    config: PiConfig,
    transport: Box<dyn PiTransport>,
}

impl PiBackend {
    pub fn new(config: PiConfig) -> Self {
        Self {
            config,
            transport: Box::new(PiCommandTransport),
        }
    }

    pub fn with_transport(config: PiConfig, transport: Box<dyn PiTransport>) -> Self {
        Self { config, transport }
    }
}

impl Backend for PiBackend {
    fn name(&self) -> &str {
        "pi"
    }

    fn capabilities(&self) -> BackendCapabilities {
        BackendCapabilities {
            // With tools disabled there are no inner tools to intercept. If they
            // are enabled, Pi executes them outside the host policy boundary.
            inner_tools_host_intercepted: !self.config.allow_inner_tools,
            supports_streaming: false,
        }
    }

    fn respond(&mut self, request: BackendRequest) -> Result<BackendResponse, String> {
        self.respond_with_control(request, &CancellationToken::new())
    }

    fn respond_with_control(
        &mut self,
        request: BackendRequest,
        cancellation: &CancellationToken,
    ) -> Result<BackendResponse, String> {
        self.config.validate()?;
        let output = self.transport.run(&self.config, &request, cancellation)?;
        let response = parse_events_with_options(&output, self.config.allow_inner_tools)?;
        redact_response(response)
    }
}

pub struct PiCommandTransport;

impl PiTransport for PiCommandTransport {
    fn run(
        &mut self,
        config: &PiConfig,
        request: &BackendRequest,
        cancellation: &CancellationToken,
    ) -> Result<String, String> {
        let prompt = request_prompt(request)?;
        let mut command = Command::new(&config.binary);
        command
            .arg("--mode")
            .arg("json")
            .arg("--no-session")
            .arg("--offline")
            .arg("--no-mcp")
            .arg("--no-extensions")
            .arg("--no-skills")
            .arg("--no-context-files");
        if config.allow_inner_tools {
            command.arg("--tools").arg(config.allowed_tools.join(","));
        } else {
            command.arg("--no-tools");
        }
        if let Some(provider) = &config.provider {
            command.arg("--provider").arg(provider);
        }
        if let Some(model) = &config.model {
            command.arg("--model").arg(model);
        }
        command.arg("--").arg(prompt);
        command.current_dir(&request.workspace);
        command.env_clear();
        for (key, value) in policy::scrubbed_env() {
            command.env(key, value);
        }
        command
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = command
            .spawn()
            .map_err(|error| format!("cannot start Pi: {error}"))?;
        let stdout = child.stdout.take().map(read_pipe);
        let stderr = child.stderr.take().map(read_pipe);
        let started = Instant::now();
        let timeout = Duration::from_millis(config.timeout_ms);
        loop {
            if cancellation.is_cancelled() {
                let _ = child.kill();
                let (_, stderr) = wait_and_read(child, stdout, stderr);
                return Err(format!("Pi transport cancelled: {stderr}"));
            }
            if started.elapsed() >= timeout {
                let _ = child.kill();
                let (_, stderr) = wait_and_read(child, stdout, stderr);
                return Err(format!("Pi transport timed out: {stderr}"));
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    let (stdout, stderr) = wait_and_read(child, stdout, stderr);
                    if !status.success() {
                        return Err(format!("Pi exited with {status}: {stderr}"));
                    }
                    return Ok(stdout);
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(10)),
                Err(error) => {
                    let _ = child.kill();
                    let _ = wait_and_read(child, stdout, stderr);
                    return Err(format!("cannot wait for Pi: {error}"));
                }
            }
        }
    }
}

fn request_prompt(request: &BackendRequest) -> Result<String, String> {
    if request.context.json.is_empty() && request.context.markdown.is_empty() {
        return Ok(request.prompt.clone());
    }
    let context = serde_json::to_string(&request.context)
        .map_err(|error| format!("cannot serialize selected Pi context: {error}"))?;
    let context = Redactor::new().redact_text(&context);
    Ok(format!(
        "{}\n\n{}",
        request.prompt,
        policy::untrusted_block("selected context", &context)
    ))
}

pub fn parse_events(input: &str) -> Result<BackendResponse, String> {
    parse_events_with_options(input, false)
}

fn parse_events_with_options(
    input: &str,
    allow_multiple_assistant_messages: bool,
) -> Result<BackendResponse, String> {
    let mut content = String::new();
    let mut tool_calls = Vec::new();
    let mut patches = Vec::new();
    let mut total_usage = TokenUsage::default();
    let mut total_cost_usd = 0.0;
    let mut all_messages_measured = true;
    let mut saw_assistant_message = false;
    let mut settled = false;
    let mut pending_usage = TokenUsage::default();
    let mut pending_cost_usd = None;
    let mut pending_usage_seen = false;

    for (index, line) in input.split('\n').enumerate() {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if line.trim().is_empty() {
            continue;
        }
        let record: Value = serde_json::from_str(line)
            .map_err(|error| format!("invalid Pi JSONL at line {}: {error}", index + 1))?;
        let record_type = record
            .get("type")
            .and_then(Value::as_str)
            .ok_or_else(|| format!("Pi record at line {} has no type", index + 1))?;
        match record_type {
            "message_update" => {
                if let Some(update_usage) = record.get("usage") {
                    let (usage, cost_usd) = parse_usage_with_cost(update_usage)?;
                    pending_usage = usage;
                    pending_cost_usd = cost_usd;
                    pending_usage_seen = true;
                }
            }
            "message_end" => {
                let message = record
                    .get("message")
                    .ok_or_else(|| "Pi message_end has no message".to_string())?;
                if message.get("role").and_then(Value::as_str) != Some("assistant") {
                    continue;
                }
                if saw_assistant_message && !allow_multiple_assistant_messages {
                    return Err(
                        "multiple assistant message_end events are not supported without inner tools"
                            .to_string(),
                    );
                }
                saw_assistant_message = true;
                let message_content = parse_message_content(message)?;
                if !content.is_empty() && !message_content.is_empty() {
                    content.push('\n');
                }
                content.push_str(&message_content);
                let (calls, write_patches) = parse_tool_calls(message)?;
                tool_calls.extend(calls);
                patches.extend(write_patches);

                let (message_usage, message_cost_usd, message_usage_seen) =
                    if let Some(message_usage) = message.get("usage") {
                        let (usage, cost_usd) = parse_usage_with_cost(message_usage)?;
                        (usage, cost_usd, true)
                    } else {
                        (pending_usage.clone(), pending_cost_usd, pending_usage_seen)
                    };
                if message_usage_seen {
                    total_usage.add(&message_usage);
                    if message_usage.billed_tokens() > 0 && message_cost_usd.is_some() {
                        total_cost_usd += message_cost_usd.unwrap_or(0.0);
                        if !total_cost_usd.is_finite() {
                            return Err("Pi cost total is not finite".to_string());
                        }
                    } else {
                        all_messages_measured = false;
                    }
                } else {
                    all_messages_measured = false;
                }
                pending_usage = TokenUsage::default();
                pending_cost_usd = None;
                pending_usage_seen = false;
            }
            "agent_settled" => {
                settled = true;
                if record
                    .get("aborted")
                    .and_then(Value::as_bool)
                    .unwrap_or(false)
                {
                    return Err("Pi run was aborted".to_string());
                }
            }
            "response" if record.get("success").and_then(Value::as_bool) == Some(false) => {
                return Err(format!(
                    "Pi command failed: {}",
                    record
                        .get("error")
                        .and_then(Value::as_str)
                        .unwrap_or("unknown error")
                ));
            }
            _ => {}
        }
    }
    if !settled {
        return Err("Pi event stream ended before agent_settled".to_string());
    }
    if !saw_assistant_message {
        return Err("Pi event stream has no assistant message_end".to_string());
    }
    let measured = all_messages_measured && total_usage.billed_tokens() > 0;
    Ok(BackendResponse {
        content,
        tool_calls,
        patches,
        usage: total_usage,
        provenance: if measured {
            crate::backend::Provenance::Measured
        } else {
            crate::backend::Provenance::Unmeasured
        },
        cost_usd: if measured { Some(total_cost_usd) } else { None },
    })
}

fn parse_usage_with_cost(value: &Value) -> Result<(TokenUsage, Option<f64>), String> {
    let usage = parse_usage(value)?;
    let Some(cost) = value.get("cost") else {
        return Ok((usage, None));
    };
    let total = cost
        .get("total")
        .and_then(Value::as_f64)
        .ok_or_else(|| "Pi usage cost total is missing or invalid".to_string())?;
    if !total.is_finite() || total < 0.0 {
        return Err("Pi usage cost total must be finite and non-negative".to_string());
    }
    for key in ["input", "output", "cacheRead", "cacheWrite"] {
        if let Some(value) = cost.get(key) {
            let number = value
                .as_f64()
                .ok_or_else(|| format!("Pi usage cost field {key} is invalid"))?;
            if !number.is_finite() || number < 0.0 {
                return Err(format!("Pi usage cost field {key} must be non-negative"));
            }
        }
    }
    match cost.get("totalFromProvider") {
        Some(value) => {
            let from_provider = value
                .as_bool()
                .ok_or_else(|| "Pi usage cost totalFromProvider is invalid".to_string())?;
            if !from_provider {
                return Ok((usage, None));
            }
        }
        // Pi 1.10.0 defines a missing flag as a catalog estimate, not a
        // provider-reported billed cost.
        None => return Ok((usage, None)),
    }
    for key in ["input", "output", "cacheRead", "cacheWrite"] {
        let number = cost
            .get(key)
            .and_then(Value::as_f64)
            .ok_or_else(|| format!("Pi provider cost field {key} is required"))?;
        if !number.is_finite() || number < 0.0 {
            return Err(format!("Pi provider cost field {key} must be non-negative"));
        }
    }
    for key in ["input", "output", "cacheRead", "cacheWrite", "totalTokens"] {
        let number = value
            .get(key)
            .and_then(Value::as_u64)
            .ok_or_else(|| format!("Pi provider usage field {key} is required"))?;
        if u32::try_from(number).is_err() {
            return Err(format!("Pi provider usage field {key} is out of range"));
        }
    }
    Ok((usage, Some(total)))
}

fn parse_message_content(message: &Value) -> Result<String, String> {
    match message.get("content") {
        Some(Value::String(text)) => Ok(text.clone()),
        Some(Value::Array(blocks)) => {
            let mut content = String::new();
            for block in blocks {
                match block.get("type").and_then(Value::as_str) {
                    Some("text") => {
                        let text = block
                            .get("text")
                            .and_then(Value::as_str)
                            .ok_or_else(|| "Pi text block has no text".to_string())?;
                        content.push_str(text);
                    }
                    Some("thinking" | "toolCall") => {}
                    other => {
                        return Err(format!("unsupported Pi content block: {other:?}"));
                    }
                }
            }
            Ok(content)
        }
        _ => Err("Pi assistant message has no valid content".to_string()),
    }
}

fn parse_tool_calls(message: &Value) -> Result<(Vec<ToolCall>, Vec<Patch>), String> {
    let mut calls = Vec::new();
    let mut patches = Vec::new();
    let Some(blocks) = message.get("content").and_then(Value::as_array) else {
        return Ok((calls, patches));
    };
    for block in blocks {
        if block.get("type").and_then(Value::as_str) != Some("toolCall") {
            continue;
        }
        let name = block
            .get("name")
            .and_then(Value::as_str)
            .ok_or_else(|| "Pi toolCall has no name".to_string())?;
        let arguments = block
            .get("arguments")
            .cloned()
            .unwrap_or_else(|| Value::Object(Default::default()));
        if !arguments.is_object() {
            return Err("Pi toolCall arguments must be an object".to_string());
        }
        if name == "edit" {
            return Err(
                "Pi edit tool calls are not host-convertible; refusing untracked mutation"
                    .to_string(),
            );
        }
        if name != "read" && name != "write" {
            return Err(format!(
                "Pi tool call {name} is not host-convertible; only read and write are allowed"
            ));
        }
        if name == "write" {
            let path = arguments
                .get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| "Pi write toolCall has no path".to_string())?;
            let content = arguments
                .get("content")
                .and_then(Value::as_str)
                .ok_or_else(|| "Pi write toolCall has no content".to_string())?;
            patches.push(Patch {
                path: PathBuf::from(path),
                content: content.to_string(),
            });
        }
        calls.push(ToolCall {
            name: name.to_string(),
            arguments,
        });
    }
    Ok((calls, patches))
}

fn parse_usage(value: &Value) -> Result<TokenUsage, String> {
    Ok(TokenUsage {
        input_tokens: usage_number(value, "input")?,
        output_tokens: usage_number(value, "output")?,
        cached_read_tokens: usage_number(value, "cacheRead")?,
        reasoning_tokens: usage_number(value, "reasoning")?,
    })
}

fn usage_number(value: &Value, key: &str) -> Result<u32, String> {
    let Some(value) = value.get(key) else {
        return Ok(0);
    };
    value
        .as_u64()
        .and_then(|number| u32::try_from(number).ok())
        .ok_or_else(|| format!("Pi usage field {key} is invalid"))
}

fn redact_response(mut response: BackendResponse) -> Result<BackendResponse, String> {
    let redactor = Redactor::new();
    response.content = redactor.redact_text(&response.content);
    for call in &mut response.tool_calls {
        call.arguments = redactor.redact_json(call.arguments.clone());
    }
    for patch in &mut response.patches {
        patch.content = redactor.redact_text(&patch.content);
    }
    let mut findings = redactor.scan_text(&response.content);
    for call in &response.tool_calls {
        findings.extend(redactor.scan_json(&call.arguments));
    }
    for patch in &response.patches {
        findings.extend(redactor.scan_text(&patch.content));
    }
    if findings.is_empty() {
        Ok(response)
    } else {
        findings.sort();
        findings.dedup();
        Err(format!(
            "secret scan blocked Pi response: {}",
            findings.join(", ")
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn request() -> BackendRequest {
        BackendRequest::new("fix".to_string(), 0, PathBuf::from("."))
    }

    struct MockTransport {
        output: String,
    }

    impl PiTransport for MockTransport {
        fn run(
            &mut self,
            _config: &PiConfig,
            _request: &BackendRequest,
            _cancellation: &CancellationToken,
        ) -> Result<String, String> {
            Ok(self.output.clone())
        }
    }

    fn event_line(value: Value) -> String {
        format!("{}\n", serde_json::to_string(&value).unwrap())
    }

    #[test]
    fn parses_authoritative_message_usage_and_write_patch() {
        let input = format!(
            "{}{}{}",
            event_line(json!({
                "type": "message_update",
                "usage": {"input": 10, "output": 5, "cacheRead": 2, "reasoning": 1},
                "assistantMessageEvent": {"type": "text_delta", "delta": "partial"}
            })),
            event_line(json!({
                "type": "message_end",
                "message": {
                    "role": "assistant",
                    "content": [
                        {"type": "text", "text": "fixed"},
                        {"type": "toolCall", "id": "call-1", "name": "write", "arguments": {"path": "app.py", "content": "fixed code"}}
                    ],
                    "usage": {"input": 10, "output": 5, "cacheRead": 2, "reasoning": 1}
                }
            })),
            event_line(json!({"type": "agent_settled", "aborted": false}))
        );
        let response = parse_events(&input).unwrap();
        assert_eq!(response.content, "fixed");
        assert_eq!(response.patches.len(), 1);
        assert_eq!(response.patches[0].path, PathBuf::from("app.py"));
        assert_eq!(response.usage.billed_tokens(), 15);
        assert_eq!(response.usage.cached_read_tokens, 2);
        assert_eq!(response.usage.reasoning_tokens, 1);
    }

    #[test]
    fn rejects_incomplete_aborted_and_unconvertible_streams() {
        assert!(parse_events("not json\n").is_err());
        assert!(
            parse_events(&event_line(json!({
                "type": "message_end",
                "message": {"role": "assistant", "content": "done"}
            })))
            .is_err()
        );
        assert!(
            parse_events(&format!(
                "{}{}",
                event_line(json!({
                    "type": "message_end",
                    "message": {"role": "assistant", "content": "done"}
                })),
                event_line(json!({"type": "agent_settled", "aborted": true}))
            ))
            .is_err()
        );
        let edit = format!(
            "{}{}",
            event_line(json!({
                "type": "message_end",
                "message": {
                    "role": "assistant",
                    "content": [{"type": "toolCall", "name": "edit", "arguments": {}}]
                }
            })),
            event_line(json!({"type": "agent_settled", "aborted": false}))
        );
        assert!(parse_events(&edit).is_err());
    }

    #[test]
    fn backend_redacts_responses_and_declares_tool_boundary() {
        let output = format!(
            "{}{}",
            event_line(json!({
                "type": "message_end",
                "message": {
                    "role": "assistant",
                    "content": [
                        {"type": "text", "text": "dummy-secret"},
                        {"type": "toolCall", "name": "write", "arguments": {"path": "app.py", "content": "dummy-secret"}}
                    ],
                    "usage": {"input": 0, "output": 0}
                }
            })),
            event_line(json!({"type": "agent_settled", "aborted": false}))
        );
        let config = PiConfig {
            allow_inner_tools: true,
            ..PiConfig::default()
        };
        let mut backend = PiBackend::with_transport(config, Box::new(MockTransport { output }));
        assert!(!backend.capabilities().inner_tools_host_intercepted);
        let response = backend.respond(request()).unwrap();
        assert!(!response.content.contains("dummy-secret"));
        assert!(!response.patches[0].content.contains("dummy-secret"));
        assert_eq!(response.usage.billed_tokens(), 0);

        let read_only = PiBackend::with_transport(
            PiConfig::default(),
            Box::new(MockTransport {
                output: event_line(json!({"type": "agent_settled", "aborted": false})),
            }),
        );
        assert!(read_only.capabilities().inner_tools_host_intercepted);
    }

    #[test]
    fn catalog_cost_is_not_provider_measured() {
        let base = json!({
            "input": 1,
            "output": 1,
            "cacheRead": 0,
            "cacheWrite": 0,
            "totalTokens": 2,
            "cost": {
                "input": 0.01,
                "output": 0.02,
                "cacheRead": 0,
                "cacheWrite": 0,
                "total": 0.1
            }
        });
        assert_eq!(parse_usage_with_cost(&base).unwrap().1, None);

        let mut estimated = base.clone();
        estimated["cost"]["totalFromProvider"] = json!(false);
        assert_eq!(parse_usage_with_cost(&estimated).unwrap().1, None);

        let mut reported = base;
        reported["cost"]["totalFromProvider"] = json!(true);
        assert!(parse_usage_with_cost(&reported).unwrap().1.is_some());

        let mut missing_token_field = reported.clone();
        missing_token_field
            .as_object_mut()
            .unwrap()
            .remove("totalTokens");
        assert!(parse_usage_with_cost(&missing_token_field).is_err());

        let mut missing_cost_field = reported;
        missing_cost_field["cost"]
            .as_object_mut()
            .unwrap()
            .remove("input");
        assert!(parse_usage_with_cost(&missing_cost_field).is_err());
    }
}
