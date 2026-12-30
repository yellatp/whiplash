use serde_json::{Value, json};
use std::fs;
use std::path::PathBuf;
use std::process::Command as ProcessCommand;
use std::time::{SystemTime, UNIX_EPOCH};
use whiplash::backend::mock::MockBackend;
use whiplash::backend::{Backend, BackendCapabilities, BackendRequest, BackendResponse};
use whiplash::context::{ContextBundle, JsonContextSource, MarkdownContextSource};
use whiplash::progress::{PhaseProgress, ProgressDocument, RequirementProgress};
use whiplash::runner;
use whiplash::task::TaskSpec;

fn temp_root(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "whiplash-context-{label}-{}-{nonce}",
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

struct CaptureBackend {
    inner: MockBackend,
    seen: Option<ContextBundle>,
}

impl CaptureBackend {
    fn new() -> Self {
        Self {
            inner: MockBackend::login_api_fix(),
            seen: None,
        }
    }
}

impl Backend for CaptureBackend {
    fn name(&self) -> &str {
        "mock"
    }

    fn capabilities(&self) -> BackendCapabilities {
        self.inner.capabilities()
    }

    fn respond(&mut self, request: BackendRequest) -> Result<BackendResponse, String> {
        self.seen = Some(request.context.clone());
        self.inner.respond(request)
    }
}

#[test]
fn runner_passes_only_selected_redacted_context() {
    let root = temp_root("runner");
    let json_path = root.join("context.json");
    fs::write(
        &json_path,
        serde_json::to_string(&json!({
            "project_name": "whiplash",
            "phases": [{"id": "phase-3", "secret": "dummy-secret"}],
            "unrelated": "do-not-send"
        }))
        .unwrap(),
    )
    .unwrap();
    let markdown_path = root.join("context.md");
    fs::write(
        &markdown_path,
        "# Project\n\n## 1. Overview\nshort\n\n## 2. Phases\nlarge\n",
    )
    .unwrap();
    let mut task = task();
    task.context.json = Some(JsonContextSource {
        path: json_path,
        select: vec!["/project_name".to_string(), "/phases/0/secret".to_string()],
    });
    task.context.markdown = Some(MarkdownContextSource {
        path: markdown_path,
        sections: vec!["1. Overview".to_string()],
    });
    let mut backend = CaptureBackend::new();
    let manifest = runner::run_task_with_backend(&task, &root.join("run"), &mut backend).unwrap();
    assert!(manifest.final_passed);
    let seen = backend.seen.unwrap();
    assert_eq!(seen.json.len(), 2);
    assert_eq!(seen.json[0].value, json!("whiplash"));
    assert_eq!(seen.json[1].value, json!("[REDACTED]"));
    assert_eq!(seen.markdown.len(), 1);
    assert!(seen.markdown[0].content.contains("short"));
    assert!(!seen.markdown[0].content.contains("large"));
    let serialized = serde_json::to_string(&seen).unwrap();
    assert!(!serialized.contains("dummy-secret"));
    assert!(!serialized.contains("do-not-send"));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn empty_context_selectors_fail_before_execution() {
    let root = temp_root("empty-selectors");
    let json_path = root.join("context.json");
    fs::write(&json_path, "{\"project_name\":\"whiplash\"}").unwrap();
    let mut task = task();
    task.context.json = Some(JsonContextSource {
        path: json_path,
        select: Vec::new(),
    });
    let run_dir = root.join("run");
    let mut backend = CaptureBackend::new();
    let error = runner::run_task_with_backend(&task, &run_dir, &mut backend).unwrap_err();
    assert_eq!(error.code, 2);
    assert!(error.message.contains("explicit selectors"));
    assert!(!run_dir.exists());
    assert!(backend.seen.is_none());
    let _ = fs::remove_dir_all(root);
}

#[test]
fn progress_cli_supports_scoped_json_and_markdown_views() {
    let root = temp_root("progress-views");
    let path = root.join("project.json");
    let mut phase = PhaseProgress::new("phase-1", "Foundation", "Build the core.");
    phase.requirements.push(RequirementProgress::new(
        "REQ-001",
        "Establish the project structure.",
    ));
    ProgressDocument::new("whiplash", vec![phase], "test-agent", "2026-01-01 00:00")
        .write(&path)
        .unwrap();

    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("progress")
        .arg("show")
        .arg("--file")
        .arg(&path)
        .arg("--select")
        .arg("/project_name,/overall_completion")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let selected: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(selected.as_array().unwrap().len(), 2);
    assert!(!selected.to_string().contains("phase-1"));

    let markdown_path = root.join("scoped.md");
    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("progress")
        .arg("export")
        .arg("--file")
        .arg(&path)
        .arg("--out")
        .arg(&markdown_path)
        .arg("--sections")
        .arg("1. Project Overview")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let markdown = fs::read_to_string(markdown_path).unwrap();
    assert!(markdown.contains("## 1. Project Overview"));
    assert!(!markdown.contains("## 5. Implementation Activity Log"));

    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("progress")
        .arg("show")
        .arg("--file")
        .arg(&path)
        .arg("--select")
        .arg("")
        .output()
        .unwrap();
    assert!(!output.status.success());
    let _ = fs::remove_dir_all(root);
}
