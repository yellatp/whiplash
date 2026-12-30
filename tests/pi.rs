use serde_json::json;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use whiplash::backend::BackendRequest;
use whiplash::backend::pi::{PiBackend, PiConfig, PiTransport};
use whiplash::cancellation::CancellationToken;
use whiplash::error::EXIT_POLICY_DENIED;
use whiplash::evidence::Provenance;
use whiplash::policy::Approval;
use whiplash::runner;
use whiplash::task::TaskSpec;

fn temp_root(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "whiplash-pi-{label}-{}-{nonce}",
        std::process::id()
    ));
    fs::create_dir_all(&path).unwrap();
    path
}

fn task() -> TaskSpec {
    let python = if cfg!(windows) { "python" } else { "python3" };
    let command = format!("{python} -m unittest discover -s .");
    TaskSpec::new(
        "login-api".to_string(),
        "Fix the login API authentication bug".to_string(),
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/login_api"),
        command.clone(),
        command,
    )
}

struct MockTransport {
    output: String,
}

impl PiTransport for MockTransport {
    fn run(
        &mut self,
        _config: &PiConfig,
        _request: &BackendRequest,
        _cancellation: &CancellationToken,
    ) -> Result<String, String> {
        Ok(self.output.clone())
    }
}

struct SequenceTransport {
    outputs: Vec<String>,
    index: usize,
}

impl PiTransport for SequenceTransport {
    fn run(
        &mut self,
        _config: &PiConfig,
        _request: &BackendRequest,
        _cancellation: &CancellationToken,
    ) -> Result<String, String> {
        let output = self
            .outputs
            .get(self.index)
            .cloned()
            .or_else(|| self.outputs.last().cloned())
            .ok_or_else(|| "sequence transport has no output".to_string())?;
        self.index += 1;
        Ok(output)
    }
}

fn write_output(patch: &str, input: u64, output_tokens: u64, cost: f64, reported: bool) -> String {
    let message = json!({
        "type": "message_end",
        "message": {
            "role": "assistant",
            "content": [
                {"type": "text", "text": "Attempted the fixture fix."},
                {"type": "toolCall", "id": "call-write", "name": "write", "arguments": {"path": "app.py", "content": patch}}
            ],
            "usage": {
                "input": input,
                "output": output_tokens,
                "cacheRead": 0,
                "cacheWrite": 0,
                "totalTokens": input + output_tokens,
                "cost": {
                    "input": cost / 2.0,
                    "output": cost / 2.0,
                    "cacheRead": 0,
                    "cacheWrite": 0,
                    "total": cost,
                    "totalFromProvider": reported
                }
            }
        }
    });
    format!(
        "{}\n{}\n",
        serde_json::to_string(&message).unwrap(),
        serde_json::to_string(&json!({"type": "agent_settled", "aborted": false})).unwrap()
    )
}

fn pi_output() -> String {
    let fixed = r#"def authenticate(username: str, password: str) -> bool:
    if username == "admin" and password == "secret":
        return True
    return False
"#;
    let message = json!({
        "type": "message_end",
        "message": {
            "role": "assistant",
            "content": [
                {"type": "text", "text": "Applied the offline Pi fix."},
                {"type": "toolCall", "id": "call-1", "name": "write", "arguments": {"path": "app.py", "content": fixed}}
            ],
            "usage": {"input": 10, "output": 5, "cacheRead": 2, "reasoning": 1}
        }
    });
    format!(
        "{}\n{}\n",
        serde_json::to_string(&message).unwrap(),
        serde_json::to_string(&json!({"type": "agent_settled", "aborted": false})).unwrap()
    )
}

#[test]
fn pi_adapter_is_offline_approved_and_unmeasured() {
    let root = temp_root("offline");
    let config = PiConfig {
        allow_inner_tools: true,
        ..PiConfig::default()
    };
    let mut backend = PiBackend::with_transport(
        config,
        Box::new(MockTransport {
            output: pi_output(),
        }),
    );

    let denied =
        runner::run_task_with_backend(&task(), &root.join("denied"), &mut backend).unwrap_err();
    assert_eq!(denied.code, EXIT_POLICY_DENIED);

    let manifest = runner::run_task_with_control(
        &task(),
        &root.join("approved"),
        &mut backend,
        CancellationToken::new(),
        Approval::approved("offline-pi-test"),
    )
    .unwrap();
    assert!(manifest.final_passed);
    assert_eq!(manifest.provenance, Provenance::Unmeasured);
    assert!(manifest.cost_usd.is_none());
    assert_eq!(manifest.tokens.billed_tokens(), 15);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn pi_adapter_propagates_measured_usage_and_cost() {
    let root = temp_root("measured");
    let fixed = r#"def authenticate(username: str, password: str) -> bool:
    if username == "admin" and password == "secret":
        return True
    return False
"#;
    let first = json!({
        "type": "message_end",
        "message": {
            "role": "assistant",
            "content": [
                {"type": "toolCall", "id": "call-read", "name": "read", "arguments": {"path": "app.py"}}
            ],
            "usage": {
                "input": 8,
                "output": 4,
                "cacheRead": 1,
                "cacheWrite": 0,
                "totalTokens": 12,
                "cost": {"input": 0.01, "output": 0.02, "cacheRead": 0.001, "cacheWrite": 0, "total": 0.031, "totalFromProvider": true}
            }
        }
    });
    let second = json!({
        "type": "message_end",
        "message": {
            "role": "assistant",
            "content": [
                {"type": "text", "text": "Applied the measured Pi fix."},
                {"type": "toolCall", "id": "call-write", "name": "write", "arguments": {"path": "app.py", "content": fixed}}
            ],
            "usage": {
                "input": 10,
                "output": 5,
                "cacheRead": 2,
                "cacheWrite": 0,
                "totalTokens": 15,
                "cost": {"input": 0.02, "output": 0.03, "cacheRead": 0.001, "cacheWrite": 0, "total": 0.05, "totalFromProvider": true}
            }
        }
    });
    let output = format!(
        "{}\n{}\n{}\n",
        serde_json::to_string(&first).unwrap(),
        serde_json::to_string(&second).unwrap(),
        serde_json::to_string(&json!({"type": "agent_settled", "aborted": false})).unwrap()
    );
    let config = PiConfig {
        allow_inner_tools: true,
        ..PiConfig::default()
    };
    let mut backend = PiBackend::with_transport(config, Box::new(MockTransport { output }));
    let manifest = runner::run_task_with_control(
        &task(),
        &root.join("approved"),
        &mut backend,
        CancellationToken::new(),
        Approval::approved("measured-pi-test"),
    )
    .unwrap();
    assert!(manifest.final_passed);
    assert_eq!(manifest.provenance, Provenance::Measured);
    assert_eq!(manifest.tokens.billed_tokens(), 27);
    assert!((manifest.cost_usd.unwrap() - 0.081).abs() < 1e-9);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn pi_adapter_aggregates_measured_cost_across_turns() {
    let root = temp_root("multi-turn-measured");
    let fixed = r#"def authenticate(username: str, password: str) -> bool:
    if username == "admin" and password == "secret":
        return True
    return False
"#;
    let mut task = task();
    task.max_followups = 1;
    let outputs = vec![
        write_output("not valid python", 5, 5, 0.01, true),
        write_output(fixed, 10, 5, 0.02, true),
    ];
    let config = PiConfig {
        allow_inner_tools: true,
        ..PiConfig::default()
    };
    let mut backend =
        PiBackend::with_transport(config, Box::new(SequenceTransport { outputs, index: 0 }));
    let manifest = runner::run_task_with_control(
        &task,
        &root.join("approved"),
        &mut backend,
        CancellationToken::new(),
        Approval::approved("multi-turn-measured-test"),
    )
    .unwrap();
    assert!(manifest.final_passed);
    assert!(!manifest.first_try_passed);
    assert_eq!(manifest.correction_turns, 1);
    assert_eq!(manifest.provenance, Provenance::Measured);
    assert_eq!(manifest.tokens.billed_tokens(), 25);
    assert!((manifest.cost_usd.unwrap() - 0.03).abs() < 1e-9);
    let _ = fs::remove_dir_all(root);
}

#[test]
fn pi_adapter_clears_cost_when_any_turn_is_unmeasured() {
    let root = temp_root("multi-turn-mixed");
    let fixed = r#"def authenticate(username: str, password: str) -> bool:
    if username == "admin" and password == "secret":
        return True
    return False
"#;
    let mut task = task();
    task.max_followups = 1;
    let outputs = vec![
        write_output("not valid python", 5, 5, 0.01, true),
        write_output(fixed, 10, 5, 0.02, false),
    ];
    let config = PiConfig {
        allow_inner_tools: true,
        ..PiConfig::default()
    };
    let mut backend =
        PiBackend::with_transport(config, Box::new(SequenceTransport { outputs, index: 0 }));
    let manifest = runner::run_task_with_control(
        &task,
        &root.join("approved"),
        &mut backend,
        CancellationToken::new(),
        Approval::approved("multi-turn-mixed-test"),
    )
    .unwrap();
    assert!(manifest.final_passed);
    assert_eq!(manifest.correction_turns, 1);
    assert_eq!(manifest.provenance, Provenance::Unmeasured);
    assert!(manifest.cost_usd.is_none());
    let _ = fs::remove_dir_all(root);
}
