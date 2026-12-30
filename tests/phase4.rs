//! Phase 4 — Evidence Lab: schema freeze, version rejection, and migration tests.

use std::fs;
use std::path::{Path, PathBuf};
use whiplash::backend::{Provenance, TokenUsage};
use whiplash::evidence::{Manifest, RunStatus, TurnRecord, read_manifest, read_turns};
use whiplash::task::SCHEMA_VERSION;

fn temp_dir(label: &str) -> PathBuf {
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "whiplash-phase4-{label}-{}-{nonce}",
        std::process::id()
    ));
    fs::create_dir_all(&path).unwrap();
    path
}

fn sample_manifest() -> Manifest {
    Manifest {
        schema_version: SCHEMA_VERSION,
        run_id: "run-1".to_string(),
        task_id: "task-1".to_string(),
        provenance: Provenance::Measured,
        status: RunStatus::Verified,
        exit_code: 0,
        error: None,
        first_try_passed: true,
        final_passed: true,
        correction_turns: 0,
        acceptance_passed: true,
        regression_passed: true,
        scope_violations: 0,
        latency_ms: 42,
        tokens: TokenUsage {
            input_tokens: 10,
            output_tokens: 5,
            cached_read_tokens: 4,
            reasoning_tokens: 2,
        },
        cost_usd: Some(0.001),
    }
}

fn sample_turn() -> TurnRecord {
    TurnRecord {
        schema_version: SCHEMA_VERSION,
        run_id: "run-1".to_string(),
        turn: 0,
        prompt: "fix".to_string(),
        response: "done".to_string(),
        tool_calls: vec![],
        patches: vec![PathBuf::from("app.py")],
        usage: TokenUsage {
            input_tokens: 10,
            output_tokens: 5,
            cached_read_tokens: 4,
            reasoning_tokens: 2,
        },
        acceptance_passed: true,
        regression_passed: true,
    }
}

#[test]
fn manifest_rejects_unknown_schema_version() {
    let mut manifest = sample_manifest();
    manifest.schema_version = SCHEMA_VERSION + 1;
    assert!(manifest.validate_schema_version().is_err());

    let ok = sample_manifest();
    assert!(ok.validate_schema_version().is_ok());
}

#[test]
fn turn_rejects_unknown_schema_version() {
    let mut turn = sample_turn();
    turn.schema_version = 99;
    assert!(turn.validate_schema_version().is_err());
}

#[test]
fn read_manifest_rejects_unknown_version_on_disk() {
    let dir = temp_dir("manifest-version");
    let mut manifest = sample_manifest();
    manifest.schema_version = SCHEMA_VERSION + 1;
    fs::write(
        dir.join("manifest.json"),
        serde_json::to_string(&manifest).unwrap(),
    )
    .unwrap();
    let error = read_manifest(&dir).unwrap_err();
    assert!(error.contains("schema_version"), "error was: {error}");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn read_turns_round_trips_and_rejects_unknown_version() {
    let dir = temp_dir("turns");
    let turn = sample_turn();
    fs::write(
        dir.join("turns.jsonl"),
        format!("{}\n", serde_json::to_string(&turn).unwrap()),
    )
    .unwrap();
    let turns = read_turns(&dir).unwrap();
    assert_eq!(turns.len(), 1);
    assert_eq!(turns[0].turn, 0);
    assert_eq!(turns[0].usage.billed_tokens(), 15);

    // An unknown version on any line must fail closed.
    let mut bad = sample_turn();
    bad.schema_version = SCHEMA_VERSION + 1;
    fs::write(
        dir.join("turns.jsonl"),
        format!("{}\n", serde_json::to_string(&bad).unwrap()),
    )
    .unwrap();
    assert!(read_turns(&dir).is_err());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn manifest_serialization_preserves_all_frozen_fields() {
    let manifest = sample_manifest();
    let value = serde_json::to_value(&manifest).unwrap();
    for field in [
        "schema_version",
        "run_id",
        "task_id",
        "provenance",
        "status",
        "first_try_passed",
        "final_passed",
        "correction_turns",
        "acceptance_passed",
        "regression_passed",
        "scope_violations",
        "latency_ms",
        "tokens",
        "cost_usd",
    ] {
        assert!(value.get(field).is_some(), "missing frozen field: {field}");
    }
    let tokens = value.get("tokens").unwrap();
    for field in [
        "input_tokens",
        "output_tokens",
        "cached_read_tokens",
        "reasoning_tokens",
    ] {
        assert!(tokens.get(field).is_some(), "missing token field: {field}");
    }
}

#[test]
fn token_subsets_are_non_overlapping() {
    // cached_read and reasoning are subsets of input/output; billed tokens are
    // only input + output, so they must never be double-counted.
    let usage = TokenUsage {
        input_tokens: 10,
        output_tokens: 5,
        cached_read_tokens: 4,
        reasoning_tokens: 2,
    };
    assert_eq!(usage.billed_tokens(), 15);
}

#[test]
fn schema_files_declare_version_one() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    for name in ["manifest.schema.json", "turns.schema.json"] {
        let text = fs::read_to_string(root.join("schemas").join(name)).unwrap();
        let value: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(
            value.get("schema_version").and_then(|v| v.as_u64()),
            Some(SCHEMA_VERSION as u64),
            "{name} must declare the frozen schema version"
        );
    }
}

#[test]
fn workspace_applies_diff_patch_and_rejects_malformed() {
    use whiplash::backend::Patch;
    use whiplash::task::PolicyConfig;
    use whiplash::workspace;

    let dir = temp_dir("diff-gate");
    let workspace_path = dir.join("workspace");
    fs::create_dir_all(&workspace_path).unwrap();
    fs::write(
        workspace_path.join("app.py"),
        "def f():\n    return False\n",
    )
    .unwrap();

    let diff_patch = Patch {
        path: PathBuf::from("app.py"),
        content: "--- a/app.py\n+++ b/app.py\n@@ -1,2 +1,2 @@\n def f():\n-    return False\n+    return True\n".to_string(),
    };
    workspace::apply_patch_with_policy(&workspace_path, &diff_patch, &PolicyConfig::default())
        .unwrap();
    let content = fs::read_to_string(workspace_path.join("app.py")).unwrap();
    assert!(content.contains("return True"));
    assert!(!content.contains("return False"));

    // A context mismatch must be rejected as a hard gate.
    let bad_patch = Patch {
        path: PathBuf::from("app.py"),
        content:
            "--- a/app.py\n+++ b/app.py\n@@ -1,2 +1,2 @@\n def f():\n-    WRONG\n+    return True\n"
                .to_string(),
    };
    assert!(
        workspace::apply_patch_with_policy(&workspace_path, &bad_patch, &PolicyConfig::default())
            .is_err()
    );
    let _ = fs::remove_dir_all(&dir);
}
