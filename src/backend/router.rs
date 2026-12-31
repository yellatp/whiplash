//! Future work — RouterBackend (ADR-002): run the agent loop through the MCP
//! router. The router routes a prompt to a model and returns a structured result
//! (content + optional patches/tool-calls/usage), which is mapped onto a
//! `BackendResponse`.

use super::{Backend, BackendCapabilities, BackendRequest, BackendResponse, Provenance};
use crate::router::Router;

pub struct RouterBackend {
    router: Router,
    model: String,
}

impl RouterBackend {
    pub fn new(router: Router, model: String) -> Self {
        Self { router, model }
    }
}

impl Backend for RouterBackend {
    fn name(&self) -> &str {
        "router"
    }

    fn capabilities(&self) -> BackendCapabilities {
        BackendCapabilities {
            inner_tools_host_intercepted: true,
            supports_streaming: false,
        }
    }

    fn respond(&mut self, request: BackendRequest) -> Result<BackendResponse, String> {
        let result = self.router.chat(&self.model, &request.prompt)?;
        let response = BackendResponse {
            content: result.content,
            tool_calls: result.tool_calls,
            patches: result.patches,
            usage: result.usage,
            provenance: Provenance::Unmeasured,
            cost_usd: None,
        };
        crate::redact::redact_response(response)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::{McpClient, McpGate, McpTransport};
    use serde_json::{Value, json};
    use std::collections::VecDeque;
    use std::path::PathBuf;

    struct MockTransport {
        responses: VecDeque<Value>,
    }

    impl McpTransport for MockTransport {
        fn request(&mut self, _method: &str, _params: Value) -> Result<Value, String> {
            self.responses
                .pop_front()
                .ok_or_else(|| "no mock response".to_string())
        }
    }

    fn router_backend(text: &str) -> RouterBackend {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "content": [{"type": "text", "text": text}],
                "is_error": false
            })]),
        };
        let client = McpClient::new(
            Box::new(transport),
            McpGate {
                allowed_tools: vec!["*".to_string()],
                denied_tools: vec![],
            },
        );
        RouterBackend::new(Router::new(client), "m".to_string())
    }

    #[test]
    fn maps_router_result_to_backend_response() {
        let mut backend = router_backend(
            r#"{"content":"fixed","patches":[{"path":"app.py","content":"return True"}],"usage":{"input_tokens":10,"output_tokens":5,"cached_read_tokens":0,"reasoning_tokens":0}}"#,
        );
        let response = backend
            .respond(BackendRequest::new(
                "fix".to_string(),
                0,
                PathBuf::from("."),
            ))
            .unwrap();
        assert_eq!(response.content, "fixed");
        assert_eq!(response.patches.len(), 1);
        assert_eq!(response.usage.billed_tokens(), 15);
        assert_eq!(response.provenance, Provenance::Unmeasured);
        assert!(response.cost_usd.is_none());
    }

    #[test]
    fn router_backend_redacts_secrets_in_patches() {
        let mut backend = router_backend(
            r#"{"content":"ok","patches":[{"path":"app.py","content":"token=dummy-secret"}]}"#,
        );
        let response = backend
            .respond(BackendRequest::new(
                "fix".to_string(),
                0,
                PathBuf::from("."),
            ))
            .unwrap();
        assert_eq!(response.patches.len(), 1);
        assert!(!response.patches[0].content.contains("dummy-secret"));
    }
}
