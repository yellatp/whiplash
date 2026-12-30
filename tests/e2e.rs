use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::process::Command as ProcessCommand;
use std::time::{SystemTime, UNIX_EPOCH};
use whiplash::backend::mock::MockBackend;
use whiplash::backend::{Backend, BackendRequest, BackendResponse, TokenUsage};
use whiplash::evidence::{Provenance, RunStatus};
use whiplash::task::TaskSpec;
use whiplash::{runner, verifier, workspace};

fn temp_root(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path =
        std::env::temp_dir().join(format!("whiplash-{label}-{}-{nonce}", std::process::id()));
    fs::create_dir_all(&path).unwrap();
    path
}

fn fixture() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/login_api")
}

fn python_command() -> String {
    let python = if cfg!(windows) { "python" } else { "python3" };
    format!("{python} -m unittest discover -s .")
}

fn task() -> TaskSpec {
    let command = python_command();
    TaskSpec::new(
        "login-api".to_string(),
        "Fix the login API authentication bug".to_string(),
        fixture(),
        command.clone(),
        command,
    )
}

#[test]
fn mock_run_verifies_login_fixture_without_touching_source() {
    let root = temp_root("mock-run");
    let source = fixture();
    let preflight_root = root.join("preflight");
    fs::create_dir_all(&preflight_root).unwrap();
    let preflight = workspace::isolate(&source, &preflight_root).unwrap();
    let command = python_command();
    let (acceptance, regression) = verifier::run_checks(&preflight, &command, &command);
    assert!(!acceptance.passed, "fixture should fail before the patch");
    assert!(!regression.passed, "fixture should fail before the patch");

    let run_dir = root.join("run");
    let manifest = runner::run_task(&task(), &run_dir).unwrap();
    assert_eq!(manifest.provenance, Provenance::Mock);
    assert_eq!(manifest.status, RunStatus::Verified);
    assert!(manifest.first_try_passed);
    assert!(manifest.final_passed);
    assert!(manifest.acceptance_passed);
    assert!(manifest.regression_passed);
    assert_eq!(manifest.correction_turns, 0);
    assert!(manifest.cost_usd.is_none());
    assert_eq!(manifest.tokens.billed_tokens(), 30);
    assert_eq!(manifest.tokens.cached_read_tokens, 4);
    assert_eq!(manifest.tokens.reasoning_tokens, 2);

    let manifest_json: Value =
        serde_json::from_str(&fs::read_to_string(run_dir.join("manifest.json")).unwrap()).unwrap();
    assert_eq!(manifest_json["schema_version"].as_u64(), Some(1));
    assert_eq!(manifest_json["provenance"].as_str(), Some("mock"));

    let turns_text = fs::read_to_string(run_dir.join("turns.jsonl")).unwrap();
    let lines: Vec<&str> = turns_text.lines().collect();
    assert_eq!(lines.len(), 1);
    let turn: Value = serde_json::from_str(lines[0]).unwrap();
    assert_eq!(turn["schema_version"].as_u64(), Some(1));

    for name in ["acceptance", "regression"] {
        let check: Value = serde_json::from_str(
            &fs::read_to_string(run_dir.join("checks").join(format!("{name}.json"))).unwrap(),
        )
        .unwrap();
        assert_eq!(check["schema_version"].as_u64(), Some(1));
        assert_eq!(check["passed"].as_bool(), Some(true));
    }
    let plan: Value =
        serde_json::from_str(&fs::read_to_string(run_dir.join("plan.json")).unwrap()).unwrap();
    assert_eq!(plan["schema_version"].as_u64(), Some(1));

    let status_output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("status")
        .arg("--run")
        .arg(&run_dir)
        .output()
        .unwrap();
    assert!(
        status_output.status.success(),
        "{}",
        String::from_utf8_lossy(&status_output.stderr)
    );
    let status_json: Value = serde_json::from_slice(&status_output.stdout).unwrap();
    assert_eq!(status_json["status"].as_str(), Some("verified"));

    let source_after = fs::read_to_string(source.join("app.py")).unwrap();
    assert!(source_after.contains("return False"));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn runner_records_retry_and_first_try_independently() {
    let root = temp_root("retry");
    let mut task = task();
    task.max_followups = 1;
    let mut fixer = MockBackend::login_api_fix();
    let fixed = fixer
        .respond(BackendRequest::new(
            "fix".to_string(),
            0,
            PathBuf::from("."),
        ))
        .unwrap();
    let no_op = BackendResponse {
        content: "No change".to_string(),
        tool_calls: Vec::new(),
        patches: Vec::new(),
        usage: TokenUsage::default(),
        provenance: Provenance::Unmeasured,
        cost_usd: None,
    };
    let mut backend = MockBackend::new(vec![no_op, fixed]);
    let run_dir = root.join("run");
    let manifest = runner::run_task_with_backend(&task, &run_dir, &mut backend).unwrap();
    assert!(!manifest.first_try_passed);
    assert!(manifest.final_passed);
    assert_eq!(manifest.correction_turns, 1);
    let turns = fs::read_to_string(run_dir.join("turns.jsonl")).unwrap();
    assert_eq!(turns.lines().count(), 2);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn cli_task_and_plan_are_versioned() {
    let root = temp_root("cli");
    let task_path = root.join("task.json");
    let command = python_command();
    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("task")
        .arg("--id")
        .arg("login-api")
        .arg("--prompt")
        .arg("Fix login")
        .arg("--fixture")
        .arg(fixture())
        .arg("--accept")
        .arg(&command)
        .arg("--regression")
        .arg(&command)
        .arg("--out")
        .arg(&task_path)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let task_json: Value = serde_json::from_str(&fs::read_to_string(&task_path).unwrap()).unwrap();
    assert_eq!(task_json["schema_version"].as_u64(), Some(1));

    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("plan")
        .arg("--task")
        .arg(&task_path)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let plan: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(plan["schema_version"].as_u64(), Some(1));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn verifier_rejects_zero_test_discovery() {
    let root = temp_root("zero-tests");
    let empty = root.join("empty");
    fs::create_dir_all(&empty).unwrap();
    let check = verifier::run_check(&empty, "acceptance", &python_command());
    assert!(!check.passed);
    assert!(check.stderr.contains("no tests were discovered"));
    let _ = fs::remove_dir_all(root);
}
