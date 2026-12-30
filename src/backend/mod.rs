pub mod cassette;
pub mod gateway;
pub mod mock;
pub mod pi;
pub mod router;

use crate::cancellation::CancellationToken;
use crate::context::ContextBundle;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Provenance {
    Mock,
    Measured,
    #[default]
    Unmeasured,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct TokenUsage {
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub cached_read_tokens: u32,
    pub reasoning_tokens: u32,
}

impl TokenUsage {
    pub fn billed_tokens(&self) -> u32 {
        self.input_tokens + self.output_tokens
    }

    pub fn add(&mut self, other: &TokenUsage) {
        self.input_tokens += other.input_tokens;
        self.output_tokens += other.output_tokens;
        self.cached_read_tokens += other.cached_read_tokens;
        self.reasoning_tokens += other.reasoning_tokens;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ToolCall {
    pub name: String,
    pub arguments: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Patch {
    pub path: PathBuf,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BackendResponse {
    pub content: String,
    pub tool_calls: Vec<ToolCall>,
    pub patches: Vec<Patch>,
    pub usage: TokenUsage,
    #[serde(default)]
    pub provenance: Provenance,
    #[serde(default)]
    pub cost_usd: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct BackendRequest {
    pub prompt: String,
    pub turn: u32,
    pub workspace: PathBuf,
    pub context: ContextBundle,
}

impl BackendRequest {
    pub fn new(prompt: String, turn: u32, workspace: PathBuf) -> Self {
        Self {
            prompt,
            turn,
            workspace,
            context: ContextBundle::default(),
        }
    }

    pub fn with_context(mut self, context: ContextBundle) -> Self {
        self.context = context;
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BackendCapabilities {
    pub inner_tools_host_intercepted: bool,
    pub supports_streaming: bool,
}

pub trait Backend {
    fn name(&self) -> &str;
    fn capabilities(&self) -> BackendCapabilities;
    fn respond(&mut self, request: BackendRequest) -> Result<BackendResponse, String>;

    fn respond_with_control(
        &mut self,
        request: BackendRequest,
        _cancellation: &CancellationToken,
    ) -> Result<BackendResponse, String> {
        self.respond(request)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_subsets_are_not_billed_twice() {
        let usage = TokenUsage {
            input_tokens: 10,
            output_tokens: 5,
            cached_read_tokens: 4,
            reasoning_tokens: 2,
        };
        assert_eq!(usage.billed_tokens(), 15);
    }
}
