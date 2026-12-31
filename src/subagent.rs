//! Phase 5 — optional subagents: isolated-context workers with a hard
//! recursion-depth cap.
//!
//! A subagent runs a focused sub-task with a fresh context window (it never
//! sees the parent's full history). Recursion depth is strictly capped (default
//! 2), so a subagent may delegate but not unboundedly.

use crate::backend::{Backend, BackendRequest, Patch, TokenUsage};
use crate::cancellation::CancellationToken;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SubagentLimits {
    pub max_depth: u32,
    pub max_turns: u32,
}

impl Default for SubagentLimits {
    fn default() -> Self {
        Self {
            max_depth: 2,
            max_turns: 1,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct SubagentResult {
    pub content: String,
    pub patches: Vec<Patch>,
    pub usage: TokenUsage,
    pub depth: u32,
    pub turns: u32,
}

/// Run a subagent with an isolated prompt. Fails closed when the depth cap is
/// exceeded. The returned patches are advisory: callers decide whether to apply
/// them under `policy.rs` (the swarm/flow orchestrators currently do not).
pub fn run_subagent(
    backend: &mut dyn Backend,
    prompt: &str,
    workspace: PathBuf,
    depth: u32,
    limits: &SubagentLimits,
    cancellation: &CancellationToken,
) -> Result<SubagentResult, String> {
    if depth > limits.max_depth {
        return Err(format!(
            "subagent recursion depth {depth} exceeds cap {}",
            limits.max_depth
        ));
    }
    if limits.max_turns == 0 {
        return Err("subagent max_turns must be greater than zero".to_string());
    }

    let mut usage = TokenUsage::default();
    let mut patches = Vec::new();
    let mut content = String::new();
    let mut turns = 0;

    for _ in 0..limits.max_turns {
        if cancellation.is_cancelled() {
            return Err("subagent cancelled".to_string());
        }
        // Fresh context each turn: the subagent sees only its own prompt, never
        // the parent's conversation history.
        let response = backend.respond_with_control(
            BackendRequest::new(prompt.to_string(), turns, workspace.clone()),
            cancellation,
        )?;
        usage.add(&response.usage);
        content = response.content;
        patches = response.patches;
        turns += 1;
    }

    Ok(SubagentResult {
        content,
        patches,
        usage,
        depth,
        turns,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backend::mock::MockBackend;

    #[test]
    fn respects_depth_cap() {
        let mut backend = MockBackend::login_api_fix();
        let limits = SubagentLimits::default();
        let error = run_subagent(
            &mut backend,
            "fix",
            PathBuf::from("."),
            3,
            &limits,
            &CancellationToken::new(),
        )
        .unwrap_err();
        assert!(error.contains("exceeds cap 2"));
    }

    #[test]
    fn runs_with_isolated_context_and_returns_usage() {
        let mut backend = MockBackend::login_api_fix();
        let result = run_subagent(
            &mut backend,
            "fix login",
            PathBuf::from("."),
            0,
            &SubagentLimits::default(),
            &CancellationToken::new(),
        )
        .unwrap();
        assert_eq!(result.depth, 0);
        assert_eq!(result.turns, 1);
        assert_eq!(result.patches.len(), 1);
        assert_eq!(result.usage.billed_tokens(), 30);
        assert!(result.content.contains("deterministic"));
    }

    #[test]
    fn rejects_zero_turns() {
        let mut backend = MockBackend::login_api_fix();
        let limits = SubagentLimits {
            max_depth: 2,
            max_turns: 0,
        };
        assert!(
            run_subagent(
                &mut backend,
                "fix",
                PathBuf::from("."),
                0,
                &limits,
                &CancellationToken::new(),
            )
            .is_err()
        );
    }
}
