use serde_json::{Value, json};
use std::fs;
use std::path::PathBuf;
use std::process::Command as ProcessCommand;
use std::time::{SystemTime, UNIX_EPOCH};
use whiplash::backend::mock::MockBackend;
use whiplash::backend::{Backend, BackendRequest, BackendResponse, Patch, TokenUsage, ToolCall};
use whiplash::cancellation::CancellationToken;
use whiplash::error::{
    EXIT_CANCELLED, EXIT_LOCK_CONFLICT, EXIT_POLICY_DENIED, EXIT_TIMED_OUT,
    EXIT_VERIFICATION_FAILED,
};
use whiplash::evidence::{Provenance, RunStatus, read_manifest};
use whiplash::lock::WorkspaceLock;
use whiplash::policy::{self, Approval, PolicyAction};
use whiplash::task::{PolicyConfig, TaskSpec};
use whiplash::{diagnostics, runner, workspace};

fn temp_root(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "whiplash-phase2-{label}-{}-{nonce}",
        std::process::id()
    ));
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

fn fixed_response() -> BackendResponse {
    let mut backend = MockBackend::login_api_fix();
    backend
        .respond(BackendRequest::new(
            "fix".to_string(),
            0,
            PathBuf::from("."),
        ))
        .unwrap()
}

#[test]
fn policy_requires_approval_and_rejects_unsafe_commands() {
    let config = PolicyConfig::default();
    assert!(policy::authorize(&config, &Approval::default(), PolicyAction::Write).is_err());
    assert!(policy::authorize(&config, &Approval::approved("test"), PolicyAction::Write).is_ok());
    assert!(policy::validate_command("rm -rf .", &config).is_err());
    assert!(
        policy::validate_command("python -m unittest discover -s .; rm -rf .", &config).is_err()
    );
    assert!(policy::validate_command("python -m unittest discover -s .", &config).is_ok());
}

#[test]
fn workspace_enforces_scope_and_excludes_credentials() {
    let root = temp_root("scope");
    let source = root.join("source");
    fs::create_dir_all(source.join("src")).unwrap();
    fs::create_dir_all(source.join("src2")).unwrap();
    fs::write(source.join("app.py"), "original").unwrap();
    fs::write(source.join(".env"), "dummy-secret").unwrap();
    fs::write(source.join("src/keep.py"), "original").unwrap();
    fs::write(source.join("src2/outside.py"), "original").unwrap();
    let config = PolicyConfig {
        allowed_paths: vec!["src/**".to_string()],
        ..PolicyConfig::default()
    };
    let run_dir = root.join("run");
    fs::create_dir_all(&run_dir).unwrap();
    let isolated = workspace::isolate_with_policy(&source, &run_dir, &config).unwrap();
    assert!(!isolated.join(".env").exists());

    let traversal = Patch {
        path: PathBuf::from("../outside"),
        content: "bad".to_string(),
    };
    assert!(workspace::apply_patch_with_policy(&isolated, &traversal, &config).is_err());
    let outside = Patch {
        path: PathBuf::from("src2/outside.py"),
        content: "bad".to_string(),
    };
    assert!(workspace::apply_patch_with_policy(&isolated, &outside, &config).is_err());
    let allowed = Patch {
        path: PathBuf::from("src/keep.py"),
        content: "updated".to_string(),
    };
    workspace::apply_patch_with_policy(&isolated, &allowed, &config).unwrap();
    assert_eq!(
        fs::read_to_string(isolated.join("src/keep.py")).unwrap(),
        "updated"
    );
    let _ = fs::remove_dir_all(root);
}

#[test]
fn lock_conflict_has_a_distinct_exit_code() {
    let root = temp_root("lock");
    let run_dir = root.join("run");
    fs::create_dir_all(&run_dir).unwrap();
    let mut lock = WorkspaceLock::acquire(&run_dir).unwrap();
    let mut backend = MockBackend::login_api_fix();
    let error = runner::run_task_with_control(
        &task(),
        &run_dir,
        &mut backend,
        CancellationToken::new(),
        Approval::approved("test"),
    )
    .unwrap_err();
    assert_eq!(error.code, EXIT_LOCK_CONFLICT);
    lock.release().unwrap();
    let _ = fs::remove_dir_all(root);
}

#[test]
fn evidence_and_diagnostics_redact_secrets() {
    let root = temp_root("redaction");
    let run_dir = root.join("run");
    let mut task = task();
    task.prompt = "Fix login dummy-secret".to_string();
    let mut response = fixed_response();
    response.content = "dummy-secret".to_string();
    response.tool_calls = vec![ToolCall {
        name: "apply_patch".to_string(),
        arguments: json!({"api_key": "dummy-secret"}),
    }];
    let mut backend = MockBackend::new(vec![response]);
    runner::run_task_with_backend(&task, &run_dir, &mut backend).unwrap();
    let turns = fs::read_to_string(run_dir.join("turns.jsonl")).unwrap();
    assert!(!turns.contains("dummy-secret"));
    assert!(turns.contains("[REDACTED]"));

    let export_dir = root.join("export");
    diagnostics::export(&run_dir, &export_dir).unwrap();
    for relative in [
        "manifest.json",
        "plan.json",
        "turns.jsonl",
        "checks/acceptance.json",
        "checks/regression.json",
        "bundle.json",
    ] {
        let text = fs::read_to_string(export_dir.join(relative)).unwrap();
        assert!(
            !text.contains("dummy-secret"),
            "secret leaked in {relative}"
        );
    }
    let _ = fs::remove_dir_all(root);
}

#[test]
fn cancellation_leaves_recoverable_manifest_and_releases_lock() {
    let root = temp_root("cancel");
    let run_dir = root.join("run");
    let cancellation = CancellationToken::new();
    cancellation.cancel();
    let mut backend = MockBackend::login_api_fix();
    let error = runner::run_task_with_control(
        &task(),
        &run_dir,
        &mut backend,
        cancellation,
        Approval::approved("test"),
    )
    .unwrap_err();
    assert_eq!(error.code, EXIT_CANCELLED);
    let manifest = read_manifest(&run_dir).unwrap();
    assert_eq!(manifest.status, RunStatus::Cancelled);
    assert_eq!(manifest.exit_code, EXIT_CANCELLED);
    assert!(!run_dir.join("lock").exists());
    let _ = fs::remove_dir_all(root);
}

#[test]
fn timeout_is_reported_and_workspace_is_restored() {
    let root = temp_root("timeout");
    let run_dir = root.join("run");
    let mut task = task();
    task.accept = "python sleep.py".to_string();
    task.regression = "python sleep.py".to_string();
    task.policy.command_timeout_ms = 50;
    let mut backend = MockBackend::login_api_fix();
    let error = runner::run_task_with_control(
        &task,
        &run_dir,
        &mut backend,
        CancellationToken::new(),
        Approval::approved("test"),
    )
    .unwrap_err();
    assert_eq!(error.code, EXIT_TIMED_OUT);
    let manifest = read_manifest(&run_dir).unwrap();
    assert_eq!(manifest.status, RunStatus::TimedOut);
    assert_eq!(manifest.exit_code, EXIT_TIMED_OUT);
    assert!(!run_dir.join("lock").exists());
    let app = fs::read_to_string(run_dir.join("workspace/app.py")).unwrap();
    assert!(app.contains("return False"));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn failed_verification_returns_exit_one_and_rolls_back() {
    let root = temp_root("failure");
    let run_dir = root.join("run");
    let mut task = task();
    task.max_followups = 0;
    let original = fs::read_to_string(fixture().join("app.py")).unwrap();
    let response = BackendResponse {
        content: "Bad patch".to_string(),
        tool_calls: Vec::new(),
        patches: vec![Patch {
            path: PathBuf::from("app.py"),
            content: "not valid python".to_string(),
        }],
        usage: TokenUsage::default(),
        provenance: Provenance::Unmeasured,
        cost_usd: None,
    };
    let mut backend = MockBackend::new(vec![response]);
    let error = runner::run_task_with_backend(&task, &run_dir, &mut backend).unwrap_err();
    assert_eq!(error.code, EXIT_VERIFICATION_FAILED);
    let manifest = read_manifest(&run_dir).unwrap();
    assert_eq!(manifest.status, RunStatus::Failed);
    assert_eq!(manifest.exit_code, EXIT_VERIFICATION_FAILED);
    let restored = fs::read_to_string(run_dir.join("workspace/app.py")).unwrap();
    assert_eq!(restored, original);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn cli_requires_approval_and_returns_policy_exit_code() {
    let root = temp_root("cli-approval");
    let task_path = root.join("task.json");
    fs::write(&task_path, serde_json::to_string_pretty(&task()).unwrap()).unwrap();
    let run_dir = root.join("denied");
    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("run")
        .arg("--task")
        .arg(&task_path)
        .arg("--out")
        .arg(&run_dir)
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(EXIT_POLICY_DENIED));
    assert_eq!(
        read_manifest(&run_dir).unwrap().status,
        RunStatus::PolicyDenied
    );

    let approved_dir = root.join("approved");
    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("run")
        .arg("--task")
        .arg(&task_path)
        .arg("--out")
        .arg(&approved_dir)
        .arg("--approve")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        read_manifest(&approved_dir).unwrap().status,
        RunStatus::Verified
    );
    let _ = fs::remove_dir_all(root);
}

#[test]
fn diagnostics_bundle_is_valid_json() {
    let root = temp_root("bundle-json");
    let run_dir = root.join("run");
    runner::run_task(&task(), &run_dir).unwrap();
    let export_dir = root.join("export");
    diagnostics::export(&run_dir, &export_dir).unwrap();
    let bundle: Value =
        serde_json::from_str(&fs::read_to_string(export_dir.join("bundle.json")).unwrap()).unwrap();
    assert_eq!(bundle["schema_version"].as_u64(), Some(1));
    assert_eq!(bundle["status"].as_str(), Some("verified"));
    let git_snapshot: Value =
        serde_json::from_str(&fs::read_to_string(run_dir.join("git.json")).unwrap()).unwrap();
    assert!(git_snapshot["is_repo"].as_bool().is_some());
    assert!(git_snapshot["status"].is_string());
    let exported_git: Value =
        serde_json::from_str(&fs::read_to_string(export_dir.join("git.json")).unwrap()).unwrap();
    assert_eq!(exported_git["schema_version"].as_u64(), Some(1));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn artifact_scan_blocks_unredacted_secrets() {
    let root = temp_root("artifact-scan");
    let text_path = root.join("artifact.txt");
    let error = whiplash::evidence::write_atomic(&text_path, b"token=dummy-secret").unwrap_err();
    assert!(error.contains("secret scan blocked"));
    assert!(!text_path.exists());

    let json_path = root.join("artifact.json");
    let error = whiplash::evidence::write_atomic(&json_path, br#"{"api_key":"abc"}"#).unwrap_err();
    assert!(error.contains("secret scan blocked"));
    assert!(!json_path.exists());
    let _ = fs::remove_dir_all(root);
}
