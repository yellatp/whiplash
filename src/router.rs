//! Future work — MCP-powered provider router (ADR-002).
//!
//! A thin, typed wrapper over the approval-gated MCP client. The actual routing
//! lives in an external MCP server (Manifest or a dedicated sidecar); Whiplash
//! only consumes a small, standard tool surface: `list_models`, `chat`,
//! `get_usage`.

use crate::backend::{Patch, TokenUsage, ToolCall};
use crate::mcp::McpClient;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct RouterModel {
    pub id: String,
}

/// Structured result returned by the router's `chat` tool (a JSON object in the
/// first text block). Patches/tool-calls/usage are optional, so a router that
/// only generates text still works, and one that fixes code can return patches.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RouterChatResult {
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub patches: Vec<Patch>,
    #[serde(default)]
    pub tool_calls: Vec<ToolCall>,
    #[serde(default)]
    pub usage: TokenUsage,
}

pub struct Router {
    client: McpClient,
}

impl Router {
    pub fn new(client: McpClient) -> Self {
        Self { client }
    }

    /// Ask the router which models it can route to. The `list_models` tool
    /// returns newline-separated model ids in its first text block.
    pub fn list_models(&mut self) -> Result<Vec<RouterModel>, String> {
        let result = self
            .client
            .call_tool("list_models", serde_json::json!({}))?;
        let text = first_text(&result);
        let models = text
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(|id| RouterModel { id: id.to_string() })
            .collect();
        Ok(models)
    }

    /// Route a single prompt to a model and return the structured result.
    pub fn chat(&mut self, model: &str, prompt: &str) -> Result<RouterChatResult, String> {
        let result = self.client.call_tool(
            "chat",
            serde_json::json!({ "model": model, "prompt": prompt }),
        )?;
        if result.is_error {
            return Err(format!(
                "router chat returned an error: {}",
                first_text(&result)
            ));
        }
        let text = first_text(&result);
        let mut parsed: RouterChatResult = serde_json::from_str(&text)
            .map_err(|error| format!("invalid router chat result: {error}"))?;
        const MAX_TOOL_OUTPUT_CHARS: usize = 8192;
        parsed.content = crate::redact::bounded_text(&parsed.content, MAX_TOOL_OUTPUT_CHARS);
        Ok(parsed)
    }

    /// Query the router's recorded usage/cost. The `get_usage` tool returns a
    /// JSON string in its first text block.
    pub fn get_usage(&mut self) -> Result<serde_json::Value, String> {
        let result = self.client.call_tool("get_usage", serde_json::json!({}))?;
        let text = first_text(&result);
        match serde_json::from_str(&text) {
            Ok(value) => Ok(value),
            Err(_) => Ok(serde_json::json!({ "raw": text })),
        }
    }
}

fn first_text(result: &crate::mcp::McpCallResult) -> String {
    result
        .content
        .iter()
        .find(|block| block.kind == "text" || block.kind.is_empty())
        .map(|block| block.text.clone())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::{McpGate, McpTransport};
    use serde_json::{Value, json};
    use std::collections::VecDeque;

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

    fn gate() -> McpGate {
        McpGate {
            allowed_tools: vec!["*".to_string()],
            denied_tools: vec![],
        }
    }

    #[test]
    fn lists_models_from_text() {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "content": [{"type": "text", "text": "deepseek/deepseek-v4-pro\nopenrouter/auto\n"}],
                "is_error": false
            })]),
        };
        let mut router = Router::new(McpClient::new(Box::new(transport), gate()));
        let models = router.list_models().unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "deepseek/deepseek-v4-pro");
        assert_eq!(models[1].id, "openrouter/auto");
    }

    #[test]
    fn chat_returns_structured_result() {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "content": [{"type": "text", "text": "{\"content\":\"hello\",\"usage\":{\"input_tokens\":10,\"output_tokens\":5,\"cached_read_tokens\":0,\"reasoning_tokens\":0}}"}],
                "is_error": false
            })]),
        };
        let mut router = Router::new(McpClient::new(Box::new(transport), gate()));
        let result = router.chat("m", "hi").unwrap();
        assert_eq!(result.content, "hello");
        assert_eq!(result.usage.billed_tokens(), 15);
        assert!(result.patches.is_empty());
    }

    #[test]
    fn chat_parses_patches() {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "content": [{"type": "text", "text": "{\"content\":\"fixed\",\"patches\":[{\"path\":\"app.py\",\"content\":\"return True\"}]}"}],
                "is_error": false
            })]),
        };
        let mut router = Router::new(McpClient::new(Box::new(transport), gate()));
        let result = router.chat("m", "fix").unwrap();
        assert_eq!(result.patches.len(), 1);
        assert_eq!(result.patches[0].path, std::path::PathBuf::from("app.py"));
    }

    #[test]
    fn chat_error_is_reported() {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "content": [{"type": "text", "text": "provider down"}],
                "is_error": true
            })]),
        };
        let mut router = Router::new(McpClient::new(Box::new(transport), gate()));
        assert!(router.chat("m", "hi").is_err());
    }

    #[test]
    fn usage_parses_json() {
        let transport = MockTransport {
            responses: VecDeque::from([json!({
                "content": [{"type": "text", "text": "{\"total_cost\": 0.01, \"tokens\": 100}"}],
                "is_error": false
            })]),
        };
        let mut router = Router::new(McpClient::new(Box::new(transport), gate()));
        let usage = router.get_usage().unwrap();
        assert_eq!(usage["total_cost"], 0.01);
    }
}
