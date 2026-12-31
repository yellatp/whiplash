use crate::backend::BackendResponse;
use crate::policy::is_sensitive_env_name;
use serde_json::Value;

#[derive(Debug, Default)]
pub struct Redactor {
    secrets: Vec<String>,
}

impl Redactor {
    pub fn new() -> Self {
        let mut secrets = vec!["dummy-secret".to_string()];
        secrets.extend(
            std::env::vars()
                .filter(|(key, value)| is_sensitive_env_name(key) && value.len() >= 4)
                .map(|(_, value)| value),
        );
        Self { secrets }
    }

    pub fn with_secrets<I, S>(secrets: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        Self {
            secrets: secrets.into_iter().map(Into::into).collect(),
        }
    }

    pub fn redact_text(&self, input: &str) -> String {
        let mut output = input.to_string();
        for secret in &self.secrets {
            if secret.len() >= 4 {
                output = output.replace(secret, "[REDACTED]");
            }
        }
        output = output
            .lines()
            .map(redact_assignment)
            .collect::<Vec<_>>()
            .join("\n");
        redact_bearer_tokens(&output)
    }

    pub fn redact_json(&self, value: Value) -> Value {
        match value {
            Value::Object(map) => map
                .into_iter()
                .map(|(key, value)| {
                    let value = if sensitive_key(&key) {
                        Value::String("[REDACTED]".to_string())
                    } else {
                        self.redact_json(value)
                    };
                    (key, value)
                })
                .collect(),
            Value::Array(values) => Value::Array(
                values
                    .into_iter()
                    .map(|value| self.redact_json(value))
                    .collect(),
            ),
            Value::String(text) => Value::String(self.redact_text(&text)),
            other => other,
        }
    }

    pub fn scan_text(&self, input: &str) -> Vec<String> {
        let mut findings = Vec::new();
        for secret in &self.secrets {
            if secret.len() >= 4 && input.contains(secret) {
                findings.push("known secret value".to_string());
            }
        }
        for line in input.lines() {
            if let Some(index) = line.find('=') {
                let key = line[..index].trim();
                let value = line[index + 1..].trim();
                if sensitive_key(key) && value != "[REDACTED]" {
                    findings.push(format!("sensitive assignment: {key}"));
                }
            }
        }
        if has_unredacted_bearer(input) {
            findings.push("bearer token".to_string());
        }
        findings.sort();
        findings.dedup();
        findings
    }

    pub fn scan_json(&self, value: &Value) -> Vec<String> {
        let mut findings = Vec::new();
        match value {
            Value::Object(map) => {
                for (key, value) in map {
                    if sensitive_key(key) && !is_redacted_json(value) {
                        findings.push(format!("sensitive field: {key}"));
                    } else {
                        findings.extend(self.scan_json(value));
                    }
                }
            }
            Value::Array(values) => {
                for value in values {
                    findings.extend(self.scan_json(value));
                }
            }
            Value::String(text) => findings.extend(self.scan_text(text)),
            _ => {}
        }
        findings.sort();
        findings.dedup();
        findings
    }
}

fn is_redacted_json(value: &Value) -> bool {
    matches!(value, Value::String(text) if text == "[REDACTED]")
}

fn has_unredacted_bearer(input: &str) -> bool {
    let mut remaining = input;
    while let Some(start) = remaining.find("Bearer ") {
        let after = &remaining[start + "Bearer ".len()..];
        let end = after
            .find(|character: char| character.is_whitespace())
            .unwrap_or(after.len());
        let token = after[..end].trim();
        if !token.is_empty() && token != "[REDACTED]" {
            return true;
        }
        remaining = &after[end..];
    }
    false
}

fn redact_assignment(line: &str) -> String {
    let Some(index) = line.find('=') else {
        return line.to_string();
    };
    let key = line[..index].trim();
    if sensitive_key(key) {
        format!("{}[REDACTED]", &line[..=index])
    } else {
        line.to_string()
    }
}

fn sensitive_key(key: &str) -> bool {
    let key = key.to_lowercase().replace('-', "_");
    if [
        "key",
        "auth",
        "api_key",
        "access_key",
        "private_key",
        "token",
        "secret",
        "password",
        "passwd",
        "credential",
        "authorization",
    ]
    .contains(&key.as_str())
    {
        return true;
    }
    [
        "_key",
        "_token",
        "_secret",
        "_password",
        "_passwd",
        "_credential",
        "_authorization",
    ]
    .iter()
    .any(|suffix| key.ends_with(suffix))
}

fn redact_bearer_tokens(input: &str) -> String {
    let mut output = String::new();
    let mut remaining = input;
    while let Some(start) = remaining.find("Bearer ") {
        output.push_str(&remaining[..start]);
        let after = &remaining[start + "Bearer ".len()..];
        let end = after
            .find(|character: char| character.is_whitespace())
            .unwrap_or(after.len());
        output.push_str("Bearer [REDACTED]");
        remaining = &after[end..];
    }
    output.push_str(remaining);
    output
}

/// Bound a text block to `max_chars`, keeping the tail (most relevant for error
/// output) and inserting a marker. Used to cap feedback, skills, and tool output
/// so the prompt never grows unbounded.
pub fn bounded_text(text: &str, max_chars: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= max_chars {
        return text.to_string();
    }
    let start = chars.len() - max_chars;
    let mut out = String::from("...[truncated]...\n");
    out.extend(chars[start..].iter());
    out
}

/// Redact a backend response and fail closed if any secret survives. Applied
/// consistently by every backend before patches/outputs reach the workspace or
/// evidence.
pub fn redact_response(mut response: BackendResponse) -> Result<BackendResponse, String> {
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
            "secret scan blocked response: {}",
            findings.join(", ")
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn redacts_known_secrets_assignments_and_bearer_tokens() {
        let redactor = Redactor::with_secrets(vec!["dummy-secret"]);
        let redacted = redactor.redact_text("token=dummy-secret\nBearer abc123\n");
        assert!(!redacted.contains("dummy-secret"));
        assert!(!redacted.contains("abc123"));
        assert!(redacted.contains("[REDACTED]"));
    }

    #[test]
    fn redacts_sensitive_json_fields_without_losing_structure() {
        let redactor = Redactor::with_secrets(Vec::<String>::new());
        let redacted =
            redactor.redact_json(json!({"api_key": "abc", "nested": {"token": "xyz"}, "ok": true}));
        assert_eq!(redacted["api_key"], "[REDACTED]");
        assert_eq!(redacted["nested"]["token"], "[REDACTED]");
        assert_eq!(redacted["ok"], true);
    }

    #[test]
    fn token_metrics_are_not_treated_as_credentials() {
        let redactor = Redactor::with_secrets(Vec::<String>::new());
        let redacted =
            redactor.redact_json(json!({"tokens": {"input_tokens": 20, "output_tokens": 10}}));
        assert_eq!(redacted["tokens"]["input_tokens"], 20);
        assert_eq!(redacted["tokens"]["output_tokens"], 10);
    }

    #[test]
    fn bounded_text_keeps_tail_and_marks_truncation() {
        let short = "hello";
        assert_eq!(bounded_text(short, 100), "hello");
        let long = "a".repeat(100);
        let bounded = bounded_text(&long, 10);
        assert!(bounded.contains("[truncated]"));
        assert!(bounded.chars().count() < 100);
    }
}
