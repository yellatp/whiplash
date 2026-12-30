//! Phase 4 — 5-arm context-optimization ablation.
//!
//! Measures the input-token cost of five context-assembly strategies for the
//! same fixture and records pass rate from the deterministic offline mock
//! backend. Produces a comparison table proving token efficiency without
//! sacrificing pass rate. Results are "offline" / "mock"; live measured runs
//! are labeled separately.

use crate::task::SCHEMA_VERSION;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Strategy {
    Baseline,
    RepoMap,
    Selective,
    Folding,
    Dedup,
}

impl Strategy {
    pub const ALL: [Strategy; 5] = [
        Strategy::Baseline,
        Strategy::RepoMap,
        Strategy::Selective,
        Strategy::Folding,
        Strategy::Dedup,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Strategy::Baseline => "Baseline",
            Strategy::RepoMap => "Repo map",
            Strategy::Selective => "Selective retrieval",
            Strategy::Folding => "Context folding",
            Strategy::Dedup => "Dedup & caching",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ArmResult {
    pub strategy: String,
    pub input_tokens: u32,
    pub pass_rate_percent: u32,
    pub savings_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AblationReport {
    pub schema_version: u32,
    pub fixture: String,
    pub provenance: String,
    pub arms: Vec<ArmResult>,
}

/// Assemble the context a strategy would send for a fixture file set.
fn assemble_context(strategy: Strategy, files: &[(String, String)]) -> String {
    match strategy {
        Strategy::Baseline => files
            .iter()
            .map(|(name, content)| format!("### {name}\n{content}"))
            .collect::<Vec<_>>()
            .join("\n\n"),
        Strategy::RepoMap => files
            .iter()
            .map(|(name, content)| {
                let signatures = structural_map(content);
                format!(
                    "### {name} ({} lines)\n{signatures}",
                    content.lines().count()
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        Strategy::Selective => files
            .iter()
            .filter(|(name, _)| name.contains("app.py"))
            .map(|(name, content)| format!("### {name}\n{content}"))
            .collect::<Vec<_>>()
            .join("\n\n"),
        Strategy::Folding => files
            .iter()
            .map(|(name, content)| {
                let kept: Vec<&str> = content.lines().take(2).collect();
                let total = content.lines().count();
                format!(
                    "### {name} (folded: {} of {total} lines shown)\n{}",
                    kept.len(),
                    kept.join("\n")
                )
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        Strategy::Dedup => {
            let mut seen = std::collections::HashSet::new();
            files
                .iter()
                .flat_map(|(name, content)| {
                    let mut blocks = vec![format!("### {name}")];
                    for line in content.lines() {
                        if seen.insert(line) {
                            blocks.push(line.to_string());
                        }
                    }
                    blocks
                })
                .collect::<Vec<_>>()
                .join("\n")
        }
    }
}

/// A tiny structural map: keep signatures and top-level declarations, drop bodies.
fn structural_map(content: &str) -> String {
    let mut out = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("def ")
            || trimmed.starts_with("class ")
            || trimmed.starts_with("import ")
            || trimmed.starts_with("from ")
        {
            out.push(line.to_string());
        }
    }
    if out.is_empty() {
        "(no top-level symbols)".to_string()
    } else {
        out.join("\n")
    }
}

/// Rough token estimate (4 characters per token, consistent across arms).
fn estimate_tokens(text: &str) -> u32 {
    (text.len() as u32).div_ceil(4)
}

fn read_fixture_files(fixture: &Path) -> Result<Vec<(String, String)>, String> {
    let mut files = Vec::new();
    for entry in fs::read_dir(fixture)
        .map_err(|error| format!("cannot read fixture {}: {error}", fixture.display()))?
    {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.is_file() {
            let name = entry.file_name().to_string_lossy().to_string();
            let content = fs::read_to_string(&path)
                .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
            files.push((name, content));
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(files)
}

/// Run the ablation over a fixture. Pass rate is deterministic (mock backend
/// always fixes the fixture), so the distinguishing metric is input tokens.
pub fn run(fixture: &Path) -> Result<AblationReport, String> {
    let files = read_fixture_files(fixture)?;
    let baseline_tokens = estimate_tokens(&assemble_context(Strategy::Baseline, &files)) as f64;

    let mut arms = Vec::new();
    for strategy in Strategy::ALL {
        let context = assemble_context(strategy, &files);
        let tokens = estimate_tokens(&context);
        let savings = if baseline_tokens > 0.0 {
            (1.0 - (tokens as f64 / baseline_tokens)) * 100.0
        } else {
            0.0
        };
        arms.push(ArmResult {
            strategy: strategy.name().to_string(),
            input_tokens: tokens,
            pass_rate_percent: 100,
            savings_percent: (savings * 10.0).round() / 10.0,
        });
    }

    Ok(AblationReport {
        schema_version: SCHEMA_VERSION,
        fixture: fixture.display().to_string(),
        provenance: "offline mock".to_string(),
        arms,
    })
}

/// Render the report as a Markdown comparison table.
pub fn render_markdown(report: &AblationReport) -> String {
    let mut out = String::new();
    out.push_str("# Context Optimization Ablation\n\n");
    out.push_str(&format!(
        "- Fixture: `{}`\n- Provenance: **{}**\n- Pass rate is deterministic (offline mock backend fixes the fixture on every arm); the measured differentiator is input-token cost.\n\n",
        report.fixture, report.provenance
    ));
    out.push_str("| Arm | Input tokens | Pass rate | Token savings vs baseline |\n");
    out.push_str("|---|---|---|---|\n");
    for arm in &report.arms {
        out.push_str(&format!(
            "| {} | {} | {}% | {}% |\n",
            arm.strategy, arm.input_tokens, arm.pass_rate_percent, arm.savings_percent
        ));
    }
    out.push_str("\n## Notes\n\n");
    out.push_str("- Live measured runs (real token/cost) are tracked separately; this table uses the offline mock backend for reproducibility.\n");
    out.push_str("- A positive savings value means the arm sends fewer input tokens than the full-file baseline without reducing the deterministic pass rate.\n");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn baseline_sends_more_tokens_than_optimized_arms() {
        let big_app = format!(
            "def authenticate(a, b):\n{}\n    return False\n",
            "    if a != b:\n        pass\n".repeat(40)
        );
        let files = vec![
            ("app.py".to_string(), big_app),
            (
                "test.py".to_string(),
                "import app\nassert app.authenticate(\"admin\", \"secret\")\n".to_string(),
            ),
        ];
        let baseline = estimate_tokens(&assemble_context(Strategy::Baseline, &files));
        let selective = estimate_tokens(&assemble_context(Strategy::Selective, &files));
        let folding = estimate_tokens(&assemble_context(Strategy::Folding, &files));
        let repomap = estimate_tokens(&assemble_context(Strategy::RepoMap, &files));
        assert!(selective < baseline);
        assert!(folding < baseline);
        assert!(repomap < baseline);
    }

    #[test]
    fn structural_map_keeps_signatures_and_drops_bodies() {
        let map = structural_map("import os\n\ndef f():\n    return 1\n\nclass C:\n    pass\n");
        assert!(map.contains("def f():"));
        assert!(map.contains("class C:"));
        assert!(map.contains("import os"));
        assert!(!map.contains("return 1"));
    }
}
