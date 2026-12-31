//! Future work — ordered software "flow" (a staged swarm pipeline).
//!
//! Unlike `run_swarm` (independent role dispatch), a flow is an *ordered*
//! sequence of stages that chain: each stage's output feeds the next, so a
//! full-stack build follows a deliberate order (requirements → design → data →
//! backend → frontend → deployment → testing → supporting). The first step is
//! interactive requirements gathering (`ProjectBrief`), not jumping into code.
//! Flows are **advisory/non-mutating**: stage output is text + usage, and
//! patches are not applied to any workspace.

use crate::backend::{Backend, TokenUsage};
use crate::cancellation::CancellationToken;
use crate::subagent::{SubagentLimits, run_subagent};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Structured requirements gathered interactively before any implementation.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct ProjectBrief {
    pub overview: String,
    #[serde(default)]
    pub database: String,
    #[serde(default)]
    pub backend: String,
    #[serde(default)]
    pub frontend: String,
    #[serde(default)]
    pub deployment: String,
    #[serde(default)]
    pub hyperscaler_services: Vec<String>,
}

impl ProjectBrief {
    pub fn render(&self) -> String {
        let mut out = format!(
            "Overview: {}\nDatabase: {}\nBackend: {}\nFrontend: {}\nDeployment: {}",
            self.overview, self.database, self.backend, self.frontend, self.deployment
        );
        if !self.hyperscaler_services.is_empty() {
            out.push_str(&format!(
                "\nHyperscaler services: {}",
                self.hyperscaler_services.join(", ")
            ));
        }
        out
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FlowStage {
    pub name: &'static str,
    pub scope: &'static str,
}

/// The canonical ordered flow for a full-stack application.
pub const FLOW_STAGES: &[FlowStage] = &[
    FlowStage {
        name: "design",
        scope: "High-level project outline, scope, and boundaries.",
    },
    FlowStage {
        name: "database",
        scope: "Database/schema design: tables, columns, and relations.",
    },
    FlowStage {
        name: "backend",
        scope: "Backend language/framework and SOLID design.",
    },
    FlowStage {
        name: "frontend",
        scope: "Frontend UI/UX and component structure.",
    },
    FlowStage {
        name: "deployment",
        scope: "Deployment strategy: hyperscaler/VPC or agnostic.",
    },
    FlowStage {
        name: "testing",
        scope: "Unit-test strategy, coverage, and expected results.",
    },
    FlowStage {
        name: "supporting",
        scope: "Reporting, analytics, and cybersecurity posture.",
    },
];

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StageResult {
    pub stage: String,
    pub content: String,
    pub usage: TokenUsage,
}

/// Run the ordered flow: each stage receives the brief plus all prior stage
/// outputs, so later stages build on earlier decisions. Advisory: stage patches
/// are intentionally not applied to any workspace.
pub fn run_flow(
    backend: &mut dyn Backend,
    brief: &ProjectBrief,
    workspace: PathBuf,
    limits: &SubagentLimits,
    cancellation: &CancellationToken,
) -> Result<Vec<StageResult>, String> {
    let mut context = format!("Project brief:\n{}", brief.render());
    let mut results = Vec::with_capacity(FLOW_STAGES.len());
    for stage in FLOW_STAGES {
        let prompt = format!("Stage: {}\nScope: {}\n\n{context}", stage.name, stage.scope);
        let sub = run_subagent(backend, &prompt, workspace.clone(), 0, limits, cancellation)?;
        context.push_str(&format!("\n\n[{} output]\n{}", stage.name, sub.content));
        results.push(StageResult {
            stage: stage.name.to_string(),
            content: sub.content,
            usage: sub.usage,
        });
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backend::mock::MockBackend;

    #[test]
    fn flow_runs_stages_in_order_and_chains() {
        let brief = ProjectBrief {
            overview: "a todo app".to_string(),
            database: "PostgreSQL".to_string(),
            backend: "Rust (axum)".to_string(),
            frontend: "React".to_string(),
            deployment: "AWS".to_string(),
            hyperscaler_services: vec!["RDS".to_string(), "EC2".to_string()],
        };
        let mut backend = MockBackend::login_api_fix();
        let results = run_flow(
            &mut backend,
            &brief,
            PathBuf::from("."),
            &SubagentLimits::default(),
            &CancellationToken::new(),
        )
        .unwrap();
        assert_eq!(results.len(), FLOW_STAGES.len());
        assert_eq!(results[0].stage, "design");
        assert_eq!(results[1].stage, "database");
        assert_eq!(results.last().unwrap().stage, "supporting");
        // Ordering is preserved.
        let names: Vec<&str> = results.iter().map(|r| r.stage.as_str()).collect();
        assert_eq!(
            names,
            FLOW_STAGES.iter().map(|s| s.name).collect::<Vec<_>>()
        );
    }

    #[test]
    fn brief_renders_all_fields() {
        let brief = ProjectBrief {
            overview: "x".to_string(),
            database: "sqlite".to_string(),
            backend: "python".to_string(),
            frontend: "react".to_string(),
            deployment: "agnostic".to_string(),
            hyperscaler_services: vec![],
        };
        let rendered = brief.render();
        assert!(rendered.contains("sqlite"));
        assert!(rendered.contains("python"));
        assert!(rendered.contains("agnostic"));
    }
}
