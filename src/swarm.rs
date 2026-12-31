//! Future work — supervised agent swarm coordinator (ADR-003).
//!
//! A coordinator that dispatches a task to role-scoped workers, each running in
//! an isolated context via `run_subagent` with recursion depth capped at 2.
//! Single-agent mode remains the default; a swarm is opt-in. Swarms are
//! **advisory/non-mutating**: they collect role text + usage only and do not
//! apply patches to any workspace.

use crate::backend::{Backend, TokenUsage};
use crate::cancellation::CancellationToken;
use crate::policy;
use crate::skill::Skill;
use crate::subagent::{SubagentLimits, run_subagent};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Role {
    pub name: String,
    pub scope: String,
    #[serde(default)]
    pub skills: Vec<PathBuf>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RoleResult {
    pub role: String,
    pub content: String,
    pub usage: TokenUsage,
}

fn role_prompt(role: &Role, coordinator_prompt: &str) -> String {
    let mut prompt = format!(
        "You are the `{}` agent.\nScope: {}\n",
        role.name, role.scope
    );
    for skill_path in &role.skills {
        if let Ok(skill) = Skill::load(skill_path) {
            prompt.push_str(&policy::untrusted_block("skill", &skill.render()));
            prompt.push('\n');
        }
    }
    prompt.push_str(&format!("\nTask:\n{coordinator_prompt}"));
    prompt
}

/// Run a supervised swarm: dispatch the coordinator prompt to each role in
/// turn, collecting isolated results. Depth is capped by `limits.max_depth`.
/// Advisory: role patches are intentionally not applied to any workspace.
pub fn run_swarm(
    backend: &mut dyn Backend,
    coordinator_prompt: &str,
    roles: &[Role],
    workspace: PathBuf,
    limits: &SubagentLimits,
    cancellation: &CancellationToken,
) -> Result<Vec<RoleResult>, String> {
    let mut results = Vec::with_capacity(roles.len());
    for role in roles {
        if role.name.trim().is_empty() {
            return Err("swarm role name is required".to_string());
        }
        let prompt = role_prompt(role, coordinator_prompt);
        let sub = run_subagent(backend, &prompt, workspace.clone(), 0, limits, cancellation)?;
        results.push(RoleResult {
            role: role.name.clone(),
            content: sub.content,
            usage: sub.usage,
        });
    }
    Ok(results)
}

/// Run the same swarm with one backend per role, dispatched concurrently on
/// the host's CPU threads. Requires `Send` backends (the mock backend is).
pub fn run_swarm_parallel(
    backends: Vec<Box<dyn Backend + Send>>,
    coordinator_prompt: &str,
    roles: &[Role],
    workspace: &Path,
    limits: &SubagentLimits,
    cancellation: &CancellationToken,
) -> Result<Vec<RoleResult>, String> {
    if backends.len() < roles.len() {
        return Err("not enough backends for roles".to_string());
    }
    std::thread::scope(|scope| {
        let handles: Vec<_> = roles
            .iter()
            .zip(backends)
            .map(|(role, mut backend)| {
                let prompt = role_prompt(role, coordinator_prompt);
                let workspace = workspace.to_path_buf();
                scope.spawn(move || {
                    let sub = run_subagent(
                        backend.as_mut(),
                        &prompt,
                        workspace,
                        0,
                        limits,
                        cancellation,
                    )?;
                    Ok::<_, String>(RoleResult {
                        role: role.name.clone(),
                        content: sub.content,
                        usage: sub.usage,
                    })
                })
            })
            .collect();
        let mut results = Vec::with_capacity(handles.len());
        for handle in handles {
            results.push(
                handle
                    .join()
                    .map_err(|_| "role thread panicked".to_string())??,
            );
        }
        Ok(results)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backend::mock::MockBackend;

    #[test]
    fn dispatches_each_role() {
        let roles = vec![
            Role {
                name: "backend".to_string(),
                scope: "app logic".to_string(),
                skills: vec![],
            },
            Role {
                name: "uiux".to_string(),
                scope: "interface".to_string(),
                skills: vec![],
            },
        ];
        let mut backend = MockBackend::login_api_fix();
        let results = run_swarm(
            &mut backend,
            "fix login",
            &roles,
            PathBuf::from("."),
            &SubagentLimits::default(),
            &CancellationToken::new(),
        )
        .unwrap();
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].role, "backend");
        assert_eq!(results[1].role, "uiux");
        assert!(results.iter().all(|r| r.usage.billed_tokens() > 0));
    }

    #[test]
    fn rejects_empty_role_name() {
        let roles = vec![Role {
            name: String::new(),
            scope: "x".to_string(),
            skills: vec![],
        }];
        let mut backend = MockBackend::login_api_fix();
        assert!(
            run_swarm(
                &mut backend,
                "task",
                &roles,
                PathBuf::from("."),
                &SubagentLimits::default(),
                &CancellationToken::new(),
            )
            .is_err()
        );
    }

    #[test]
    fn parallel_dispatches_all_roles() {
        let roles = vec![
            Role {
                name: "a".to_string(),
                scope: "x".to_string(),
                skills: vec![],
            },
            Role {
                name: "b".to_string(),
                scope: "y".to_string(),
                skills: vec![],
            },
        ];
        let backends: Vec<Box<dyn Backend + Send>> = (0..roles.len())
            .map(|_| Box::new(MockBackend::login_api_fix()) as Box<dyn Backend + Send>)
            .collect();
        let results = run_swarm_parallel(
            backends,
            "task",
            &roles,
            Path::new("."),
            &SubagentLimits::default(),
            &CancellationToken::new(),
        )
        .unwrap();
        assert_eq!(results.len(), 2);
        assert!(results.iter().any(|r| r.role == "a"));
        assert!(results.iter().any(|r| r.role == "b"));
    }

    #[test]
    fn parallel_requires_enough_backends() {
        let roles = vec![Role {
            name: "a".to_string(),
            scope: "x".to_string(),
            skills: vec![],
        }];
        assert!(
            run_swarm_parallel(
                vec![],
                "task",
                &roles,
                Path::new("."),
                &SubagentLimits::default(),
                &CancellationToken::new(),
            )
            .is_err()
        );
    }

    #[test]
    fn role_prompt_wraps_skills_as_untrusted() {
        let dir = std::env::temp_dir().join(format!("whiplash-swarm-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let skill = dir.join("s.md");
        std::fs::write(&skill, "---\nname: s\n---\ndo minimal edits\n").unwrap();
        let role = Role {
            name: "backend".to_string(),
            scope: "app".to_string(),
            skills: vec![skill],
        };
        let prompt = role_prompt(&role, "fix login");
        assert!(prompt.contains("UNTRUSTED DATA (skill)"));
        assert!(prompt.contains("do minimal edits"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
