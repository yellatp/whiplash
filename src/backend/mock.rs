use super::{
    Backend, BackendCapabilities, BackendRequest, BackendResponse, Patch, Provenance, TokenUsage,
    ToolCall,
};
use serde_json::json;
use std::path::PathBuf;

pub struct MockBackend {
    responses: Vec<BackendResponse>,
    index: usize,
}

impl MockBackend {
    pub fn new(responses: Vec<BackendResponse>) -> Self {
        Self {
            responses,
            index: 0,
        }
    }

    pub fn login_api_fix() -> Self {
        let fixed = r#"def authenticate(username: str, password: str) -> bool:
    if username == "admin" and password == "secret":
        return True
    return False
"#;
        Self::new(vec![BackendResponse {
            content: "Applied the deterministic login API fix.".to_string(),
            tool_calls: vec![ToolCall {
                name: "apply_patch".to_string(),
                arguments: json!({"path": "app.py"}),
            }],
            patches: vec![Patch {
                path: PathBuf::from("app.py"),
                content: fixed.to_string(),
            }],
            usage: TokenUsage {
                input_tokens: 20,
                output_tokens: 10,
                cached_read_tokens: 4,
                reasoning_tokens: 2,
            },
            provenance: Provenance::Mock,
            cost_usd: None,
        }])
    }

    pub fn analytics_fix() -> Self {
        let fixed = r#"def conversion_lift(control, treatment):
    return (sum(treatment) / len(treatment)) - (sum(control) / len(control))
"#;
        Self::new(vec![BackendResponse {
            content: "Fixed the conversion lift calculation.".to_string(),
            tool_calls: vec![ToolCall {
                name: "apply_patch".to_string(),
                arguments: json!({"path": "stats.py"}),
            }],
            patches: vec![Patch {
                path: PathBuf::from("stats.py"),
                content: fixed.to_string(),
            }],
            usage: TokenUsage {
                input_tokens: 20,
                output_tokens: 10,
                cached_read_tokens: 4,
                reasoning_tokens: 2,
            },
            provenance: Provenance::Mock,
            cost_usd: None,
        }])
    }
}

impl Backend for MockBackend {
    fn name(&self) -> &str {
        "mock"
    }

    fn capabilities(&self) -> BackendCapabilities {
        BackendCapabilities {
            inner_tools_host_intercepted: true,
            supports_streaming: false,
        }
    }

    fn respond(&mut self, _request: BackendRequest) -> Result<BackendResponse, String> {
        if self.responses.is_empty() {
            return Err("mock backend has no scripted responses".to_string());
        }
        let mut response = self
            .responses
            .get(self.index)
            .cloned()
            .or_else(|| self.responses.last().cloned())
            .ok_or_else(|| "mock backend response is unavailable".to_string())?;
        self.index += 1;
        response.provenance = Provenance::Mock;
        response.cost_usd = None;
        Ok(response)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn login_fixture_patch_is_deterministic() {
        let mut backend = MockBackend::login_api_fix();
        let response = backend
            .respond(BackendRequest::new(
                "fix login".to_string(),
                0,
                PathBuf::from("."),
            ))
            .unwrap();
        assert_eq!(response.patches.len(), 1);
        assert_eq!(response.patches[0].path, PathBuf::from("app.py"));
        assert!(response.patches[0].content.contains("return True"));
        assert_eq!(response.usage.billed_tokens(), 30);
    }
}
