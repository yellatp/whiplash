use super::{
    Backend, BackendCapabilities, BackendRequest, BackendResponse, Patch, Provenance, TokenUsage,
    ToolCall,
};
use crate::cancellation::CancellationToken;
use crate::policy;
use crate::redact::Redactor;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::time::Duration;

/// Configuration for the OpenAI-compatible gateway adapter (e.g. a self-hosted
/// Manifest LLM Gateway at `http://localhost:2099`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GatewayConfig {
    /// Gateway base URL, e.g. `http://localhost:2099` (no trailing slash).
    pub base_url: String,
    /// Agent API key (Manifest `mnfst_...` key) used as `Authorization: Bearer`.
    pub api_key: String,
    /// Model id sent in the request body (`auto` for gateway routing).
    pub model: String,
    /// Per-run correlation id, sent as the `X-Session-Key` header and used to
    /// aggregate recorded cost from the gateway's usage endpoint.
    pub run_id: String,
    /// Optional agent name for usage filtering (recorded for attribution).
    pub agent_name: Option<String>,
    /// Optional admin/management API key used for the two-step cost retrieval
    /// against `/api/v1/messages`, which requires tenant-scoped auth the agent
    /// key alone cannot satisfy.
    pub admin_api_key: Option<String>,
    pub timeout_ms: u64,
}

impl Default for GatewayConfig {
    fn default() -> Self {
        Self {
            base_url: "http://localhost:2099".to_string(),
            api_key: String::new(),
            model: "auto".to_string(),
            run_id: String::new(),
            agent_name: None,
            admin_api_key: None,
            timeout_ms: 30_000,
        }
    }
}

impl GatewayConfig {
    pub fn validate(&self) -> Result<(), String> {
        if self.base_url.trim().is_empty() {
            return Err("gateway base URL is required".to_string());
        }
        if self.api_key.trim().is_empty() {
            return Err("gateway API key is required".to_string());
        }
        if self.model.trim().is_empty() {
            return Err("gateway model is required".to_string());
        }
        if self.run_id.trim().is_empty() {
            return Err("gateway run id is required".to_string());
        }
        if self.timeout_ms == 0 {
            return Err("gateway timeout must be greater than zero".to_string());
        }
        if let Some(agent_name) = &self.agent_name
            && agent_name.trim().is_empty()
        {
            return Err("gateway agent name must not be empty".to_string());
        }
        if let Some(admin_api_key) = &self.admin_api_key
            && admin_api_key.trim().is_empty()
        {
            return Err("gateway admin API key must not be empty".to_string());
        }
        Ok(())
    }
}

/// Transport boundary so the two HTTP calls can be mocked offline. The real
/// transport (`GatewayHttpTransport`) performs the chat call and the follow-up
/// usage lookup; tests substitute a scripted transport.
pub trait GatewayTransport {
    fn chat(&mut self, config: &GatewayConfig, request: &BackendRequest) -> Result<String, String>;
    fn usage(&mut self, config: &GatewayConfig) -> Result<String, String>;
}

pub struct GatewayBackend {
    config: GatewayConfig,
    transport: Box<dyn GatewayTransport>,
    /// Cumulative cost already reported to the runner; the per-turn cost is the
    /// delta between the gateway's recorded total and this value.
    last_reported_cost: f64,
}

impl GatewayBackend {
    pub fn new(config: GatewayConfig) -> Self {
        Self {
            config,
            transport: Box::new(GatewayHttpTransport),
            last_reported_cost: 0.0,
        }
    }

    pub fn with_transport(config: GatewayConfig, transport: Box<dyn GatewayTransport>) -> Self {
        Self {
            config,
            transport,
            last_reported_cost: 0.0,
        }
    }
}

impl Backend for GatewayBackend {
    fn name(&self) -> &str {
        "gateway"
    }

    fn capabilities(&self) -> BackendCapabilities {
        BackendCapabilities {
            // The gateway is a pure HTTP model call: it returns content and tool
            // calls as data and never executes tools on the host. Any returned
            // patch is applied by Whiplash under `policy.rs`, so there are no
            // inner tools to intercept.
            inner_tools_host_intercepted: true,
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
        if cancellation.is_cancelled() {
            return Err("gateway transport cancelled".to_string());
        }
        let chat_body = self.transport.chat(&self.config, &request)?;
        let mut response = parse_chat_completion(&chat_body)?;

        // Two-step measured-cost retrieval: the OpenAI-compatible response only
        // carries token usage, so recorded cost is read back from the gateway's
        // usage endpoint and reported as the per-turn delta. This fails closed:
        // if the usage endpoint is unavailable, returns no cost, or reports a
        // non-positive delta, provenance stays `unmeasured` and cost stays null.
        if let Ok(usage_body) = self.transport.usage(&self.config)
            && let Ok(total) = parse_run_cost(&usage_body)
        {
            let delta = total - self.last_reported_cost;
            if delta.is_finite() && delta >= 0.0 && response.usage.billed_tokens() > 0 {
                self.last_reported_cost = total;
                response.cost_usd = Some(delta);
                response.provenance = Provenance::Measured;
            }
        }

        redact_response(response)
    }
}

pub struct GatewayHttpTransport;

impl GatewayTransport for GatewayHttpTransport {
    fn chat(&mut self, config: &GatewayConfig, request: &BackendRequest) -> Result<String, String> {
        let prompt = request_prompt(request)?;
        let body = json!({
            "model": config.model,
            "messages": [{"role": "user", "content": prompt}],
            "tools": [
                {
                    "type": "function",
                    "function": {
                        "name": "write",
                        "description": "Write a file inside the isolated workspace",
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "path": {"type": "string", "description": "Path relative to the workspace root"},
                                "content": {"type": "string", "description": "Complete file contents to write"}
                            },
                            "required": ["path", "content"]
                        }
                    }
                }
            ]
        });
        let url = format!(
            "{}/v1/chat/completions",
            config.base_url.trim_end_matches('/')
        );
        let body_str = serde_json::to_string(&body)
            .map_err(|error| format!("cannot serialize gateway chat request: {error}"))?;
        let agent = build_agent(config.timeout_ms)?;
        let mut response = agent
            .post(&url)
            .header("Authorization", format!("Bearer {}", config.api_key))
            .header("Content-Type", "application/json")
            .header("X-Session-Key", &config.run_id)
            .send(body_str)
            .map_err(|error| format!("gateway chat request failed: {error}"))?;
        if response.status().as_u16() != 200 {
            return Err(format!(
                "gateway chat returned HTTP {}",
                response.status().as_u16()
            ));
        }
        response
            .body_mut()
            .read_to_string()
            .map_err(|error| format!("gateway chat read failed: {error}"))
    }

    fn usage(&mut self, config: &GatewayConfig) -> Result<String, String> {
        let base = config.base_url.trim_end_matches('/');
        let url = if let Some(agent_name) = &config.agent_name {
            format!(
                "{}/api/v1/messages?limit=200&include_total=true&agent_name={}",
                base, agent_name
            )
        } else {
            format!("{}/api/v1/messages?limit=200&include_total=true", base)
        };
        let agent = build_agent(config.timeout_ms)?;
        let mut builder = agent.get(&url);
        builder = if let Some(admin_api_key) = &config.admin_api_key {
            builder.header("X-API-Key", admin_api_key)
        } else {
            builder.header("Authorization", format!("Bearer {}", config.api_key))
        };
        let mut response = builder
            .call()
            .map_err(|error| format!("gateway usage request failed: {error}"))?;
        if response.status().as_u16() != 200 {
            return Err(format!(
                "gateway usage returned HTTP {}",
                response.status().as_u16()
            ));
        }
        response
            .body_mut()
            .read_to_string()
            .map_err(|error| format!("gateway usage read failed: {error}"))
    }
}

fn build_agent(timeout_ms: u64) -> Result<ureq::Agent, String> {
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_millis(timeout_ms)))
        .build();
    Ok(config.into())
}

fn request_prompt(request: &BackendRequest) -> Result<String, String> {
    if request.context.json.is_empty() && request.context.markdown.is_empty() {
        return Ok(request.prompt.clone());
    }
    let context = serde_json::to_string(&request.context)
        .map_err(|error| format!("cannot serialize selected gateway context: {error}"))?;
    let context = Redactor::new().redact_text(&context);
    Ok(format!(
        "{}\n\n{}",
        request.prompt,
        policy::untrusted_block("selected context", &context)
    ))
}

/// Parse an OpenAI-compatible chat completion into a `BackendResponse` (without
/// cost). Token usage is required; cached/reasoning subsets are optional.
pub fn parse_chat_completion(input: &str) -> Result<BackendResponse, String> {
    let value: Value = serde_json::from_str(input)
        .map_err(|error| format!("gateway response is not JSON: {error}"))?;
    let choices = value
        .get("choices")
        .and_then(Value::as_array)
        .ok_or_else(|| "gateway response has no choices".to_string())?;
    let choice = choices
        .first()
        .ok_or_else(|| "gateway response has an empty choices array".to_string())?;
    let message = choice
        .get("message")
        .ok_or_else(|| "gateway choice has no message".to_string())?;
    let (content, tool_calls, patches) = parse_message(message)?;
    let usage = value
        .get("usage")
        .ok_or_else(|| "gateway response has no usage".to_string())?;
    let usage = parse_usage(usage)?;
    Ok(BackendResponse {
        content,
        tool_calls,
        patches,
        usage,
        provenance: Provenance::Unmeasured,
        cost_usd: None,
    })
}

fn parse_message(message: &Value) -> Result<(String, Vec<ToolCall>, Vec<Patch>), String> {
    let content = match message.get("content") {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Null) | None => String::new(),
        _ => return Err("gateway message content must be a string or null".to_string()),
    };
    let mut calls = Vec::new();
    let mut patches = Vec::new();
    let Some(tool_calls) = message.get("tool_calls").and_then(Value::as_array) else {
        return Ok((content, calls, patches));
    };
    for call in tool_calls {
        let function = call
            .get("function")
            .ok_or_else(|| "gateway tool call has no function".to_string())?;
        let name = function
            .get("name")
            .and_then(Value::as_str)
            .ok_or_else(|| "gateway tool call has no name".to_string())?;
        let arguments: Value = match function.get("arguments") {
            Some(Value::String(text)) => serde_json::from_str(text).map_err(|error| {
                format!("gateway tool call arguments are invalid JSON: {error}")
            })?,
            Some(value) => value.clone(),
            None => Value::Object(Default::default()),
        };
        if !arguments.is_object() {
            return Err("gateway tool call arguments must be an object".to_string());
        }
        calls.push(ToolCall {
            name: name.to_string(),
            arguments: arguments.clone(),
        });
        if matches!(name, "apply_patch" | "patch" | "write_file" | "write") {
            let path = arguments
                .get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| format!("gateway {name} call has no path"))?;
            let content = arguments
                .get("content")
                .and_then(Value::as_str)
                .ok_or_else(|| format!("gateway {name} call has no content"))?;
            patches.push(Patch {
                path: PathBuf::from(path),
                content: content.to_string(),
            });
        }
    }
    Ok((content, calls, patches))
}

fn parse_usage(value: &Value) -> Result<TokenUsage, String> {
    let prompt = value
        .get("prompt_tokens")
        .and_then(Value::as_u64)
        .ok_or_else(|| "gateway usage is missing prompt_tokens".to_string())?;
    let completion = value
        .get("completion_tokens")
        .and_then(Value::as_u64)
        .ok_or_else(|| "gateway usage is missing completion_tokens".to_string())?;
    let cached = value
        .get("prompt_tokens_details")
        .and_then(|details| details.get("cached_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let reasoning = value
        .get("completion_tokens_details")
        .and_then(|details| details.get("reasoning_tokens"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    Ok(TokenUsage {
        input_tokens: to_u32(prompt, "prompt_tokens")?,
        output_tokens: to_u32(completion, "completion_tokens")?,
        cached_read_tokens: to_u32(cached, "cached_tokens")?,
        reasoning_tokens: to_u32(reasoning, "reasoning_tokens")?,
    })
}

/// Sum recorded cost from the gateway's usage endpoint. Accepts a top-level
/// array or a `data`/`messages` list; each item may expose `cost` (number) or
/// `usage.cost.total`. Fails closed when no cost is present.
pub fn parse_run_cost(input: &str) -> Result<f64, String> {
    let value: Value = serde_json::from_str(input)
        .map_err(|error| format!("gateway usage is not JSON: {error}"))?;
    let list: Vec<&Value> = if let Some(array) = value.as_array() {
        array.iter().collect()
    } else if let Some(array) = value.get("data").and_then(Value::as_array) {
        array.iter().collect()
    } else if let Some(array) = value.get("messages").and_then(Value::as_array) {
        array.iter().collect()
    } else if let Some(array) = value.get("items").and_then(Value::as_array) {
        array.iter().collect()
    } else {
        return Err("gateway usage response has no message list".to_string());
    };
    let mut total = 0.0;
    let mut found = false;
    for item in list {
        let cost = item
            .get("cost")
            .and_then(cost_f64)
            .or_else(|| item.get("cost_usd").and_then(cost_f64))
            .or_else(|| {
                item.get("usage")
                    .and_then(|usage| usage.get("cost"))
                    .and_then(|cost| cost.get("total"))
                    .and_then(cost_f64)
            });
        if let Some(cost) = cost {
            if !cost.is_finite() || cost < 0.0 {
                return Err("gateway usage cost is invalid".to_string());
            }
            total += cost;
            found = true;
        }
    }
    if !found {
        return Err("gateway usage response has no cost".to_string());
    }
    Ok(total)
}

fn cost_f64(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|text| text.parse::<f64>().ok()))
}

fn to_u32(value: u64, field: &str) -> Result<u32, String> {
    u32::try_from(value).map_err(|_| format!("gateway usage {field} is out of range"))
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
            "secret scan blocked gateway response: {}",
            findings.join(", ")
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn config() -> GatewayConfig {
        GatewayConfig {
            run_id: "run_test".to_string(),
            api_key: "mnfst_test_key".to_string(),
            ..GatewayConfig::default()
        }
    }

    #[test]
    fn parses_chat_completion_usage_and_content() {
        let body = json!({
            "choices": [{
                "index": 0,
                "message": {"role": "assistant", "content": "Fixed."},
                "finish_reason": "stop"
            }],
            "usage": {
                "prompt_tokens": 20,
                "completion_tokens": 10,
                "total_tokens": 30,
                "prompt_tokens_details": {"cached_tokens": 4},
                "completion_tokens_details": {"reasoning_tokens": 2}
            }
        });
        let response = parse_chat_completion(&body.to_string()).unwrap();
        assert_eq!(response.content, "Fixed.");
        assert_eq!(response.usage.input_tokens, 20);
        assert_eq!(response.usage.output_tokens, 10);
        assert_eq!(response.usage.cached_read_tokens, 4);
        assert_eq!(response.usage.reasoning_tokens, 2);
        assert_eq!(response.usage.billed_tokens(), 30);
        assert_eq!(response.provenance, Provenance::Unmeasured);
        assert!(response.cost_usd.is_none());
    }

    #[test]
    fn parses_tool_call_into_patch() {
        let body = json!({
            "choices": [{
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": null,
                    "tool_calls": [{
                        "type": "function",
                        "function": {
                            "name": "write",
                            "arguments": "{\"path\": \"app.py\", \"content\": \"return True\"}"
                        }
                    }]
                },
                "finish_reason": "tool_calls"
            }],
            "usage": {"prompt_tokens": 5, "completion_tokens": 3, "total_tokens": 8}
        });
        let response = parse_chat_completion(&body.to_string()).unwrap();
        assert_eq!(response.patches.len(), 1);
        assert_eq!(response.patches[0].path, PathBuf::from("app.py"));
        assert_eq!(response.patches[0].content, "return True");
        assert_eq!(response.tool_calls.len(), 1);
    }

    #[test]
    fn rejects_missing_usage() {
        let body = json!({
            "choices": [{"index": 0, "message": {"role": "assistant", "content": "hi"}}]
        });
        assert!(parse_chat_completion(&body.to_string()).is_err());
    }

    #[test]
    fn sums_run_cost_from_data_list() {
        let body = json!({
            "data": [
                {"id": "m1", "cost": 0.03},
                {"id": "m2", "cost": 0.02}
            ]
        });
        assert_eq!(parse_run_cost(&body.to_string()).unwrap(), 0.05);
    }

    #[test]
    fn sums_run_cost_from_items_list() {
        let body = json!({
            "items": [
                {"id": "m1", "cost": "0.03"},
                {"id": "m2", "cost": 0.02}
            ]
        });
        assert_eq!(parse_run_cost(&body.to_string()).unwrap(), 0.05);
    }

    #[test]
    fn sums_run_cost_from_usage_cost_total() {
        let body = json!([
            {"usage": {"cost": {"total": 0.01}}},
            {"usage": {"cost": {"total": 0.04}}}
        ]);
        assert_eq!(parse_run_cost(&body.to_string()).unwrap(), 0.05);
    }

    #[test]
    fn run_cost_fails_closed_without_cost() {
        assert!(parse_run_cost("{\"data\": [{\"id\": \"m1\"}]}").is_err());
        assert!(parse_run_cost("{}").is_err());
        assert!(parse_run_cost("{\"data\": [{\"cost\": -1.0}]}").is_err());
    }

    struct MockTransport {
        chat: String,
        usage: Option<String>,
    }

    impl GatewayTransport for MockTransport {
        fn chat(
            &mut self,
            _config: &GatewayConfig,
            _request: &BackendRequest,
        ) -> Result<String, String> {
            Ok(self.chat.clone())
        }

        fn usage(&mut self, _config: &GatewayConfig) -> Result<String, String> {
            self.usage.clone().ok_or_else(|| "no usage".to_string())
        }
    }

    fn chat_body() -> String {
        json!({
            "choices": [{"index": 0, "message": {"role": "assistant", "content": "ok"}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}
        })
        .to_string()
    }

    #[test]
    fn backend_reports_measured_delta_cost() {
        let transport = MockTransport {
            chat: chat_body(),
            usage: Some("{\"data\": [{\"cost\": 0.03}]}".to_string()),
        };
        let mut backend = GatewayBackend::with_transport(config(), Box::new(transport));
        let response = backend
            .respond(BackendRequest::new(
                "fix".to_string(),
                0,
                PathBuf::from("."),
            ))
            .unwrap();
        assert_eq!(response.provenance, Provenance::Measured);
        assert_eq!(response.cost_usd, Some(0.03));
    }

    #[test]
    fn backend_stays_unmeasured_when_usage_missing() {
        let transport = MockTransport {
            chat: chat_body(),
            usage: None,
        };
        let mut backend = GatewayBackend::with_transport(config(), Box::new(transport));
        let response = backend
            .respond(BackendRequest::new(
                "fix".to_string(),
                0,
                PathBuf::from("."),
            ))
            .unwrap();
        assert_eq!(response.provenance, Provenance::Unmeasured);
        assert!(response.cost_usd.is_none());
    }

    #[test]
    fn config_rejects_missing_required_fields() {
        let mut bad = config();
        bad.api_key = String::new();
        assert!(bad.validate().is_err());

        let mut bad = config();
        bad.run_id = String::new();
        assert!(bad.validate().is_err());

        let mut bad = config();
        bad.timeout_ms = 0;
        assert!(bad.validate().is_err());
    }
}
