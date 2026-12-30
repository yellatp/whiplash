use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::process::Command as ProcessCommand;
use std::time::{SystemTime, UNIX_EPOCH};
use whiplash::progress::{
    ActivityInput, DevelopmentStatus, PhaseApproval, PhaseProgress, ProgressDocument,
    RequirementProgress, TestResult, VerificationStatus,
};

fn temp_root(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "whiplash-progress-{label}-{}-{nonce}",
        std::process::id()
    ));
    fs::create_dir_all(&path).unwrap();
    path
}

fn document() -> ProgressDocument {
    let mut phase = PhaseProgress::new("phase-1", "Foundation", "Build the core.");
    phase.requirements.push(RequirementProgress::new(
        "REQ-001",
        "Establish the project structure.",
    ));
    ProgressDocument::new("whiplash", vec![phase], "test-agent", "2026-01-01 00:00")
}

fn activity() -> ActivityInput {
    ActivityInput {
        action: "Implemented".to_string(),
        files_modified: vec!["src/lib.rs".to_string()],
        changes_made: "Added the core module.".to_string(),
        tests_performed: "cargo test --offline".to_string(),
        test_result: TestResult::Pass,
        blockers: Vec::new(),
    }
}

#[test]
fn progress_cli_updates_activity_and_exports_markdown() {
    let root = temp_root("cli");
    let path = root.join("project.json");
    document().write(&path).unwrap();

    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("progress")
        .arg("show")
        .arg("--file")
        .arg(&path)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let shown: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(shown["schema_version"].as_u64(), Some(1));
    assert_eq!(shown["project_name"].as_str(), Some("whiplash"));

    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("progress")
        .arg("update")
        .arg("--file")
        .arg(&path)
        .arg("--phase")
        .arg("phase-1")
        .arg("--requirement")
        .arg("REQ-001")
        .arg("--status")
        .arg("completed")
        .arg("--verification")
        .arg("passed")
        .arg("--action")
        .arg("Implemented")
        .arg("--files")
        .arg("src/lib.rs")
        .arg("--changes")
        .arg("Added the core module.")
        .arg("--tests")
        .arg("cargo test --offline")
        .arg("--test-result")
        .arg("pass")
        .arg("--timestamp")
        .arg("2026-01-02 00:00")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let updated = ProgressDocument::read(&path).unwrap();
    assert_eq!(updated.activity_log.len(), 1);
    assert_eq!(updated.activity_log[0].update, 1);
    assert_eq!(
        updated.phases[0].requirements[0].status,
        DevelopmentStatus::Completed
    );

    let markdown_path = root.join("PROJECT_PROGRESS.md");
    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("progress")
        .arg("export")
        .arg("--file")
        .arg(&path)
        .arg("--out")
        .arg(&markdown_path)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let markdown = fs::read_to_string(markdown_path).unwrap();
    assert!(markdown.contains("## 1. Project Overview"));
    assert!(markdown.contains("Update #001"));
    assert!(markdown.contains("cargo test --offline"));
    let _ = fs::remove_dir_all(root);
}

#[test]
fn progress_completion_requires_verification_and_phase_approval() {
    let mut document = document();
    let error = document
        .update_requirement(
            "phase-1",
            "REQ-001",
            DevelopmentStatus::Completed,
            None,
            activity(),
            "2026-01-02 00:00",
        )
        .unwrap_err();
    assert!(error.contains("verification"));
    assert!(document.activity_log.is_empty());

    document
        .update_requirement(
            "phase-1",
            "REQ-001",
            DevelopmentStatus::Completed,
            Some(VerificationStatus::Passed),
            activity(),
            "2026-01-02 00:00",
        )
        .unwrap();
    let error = document
        .update_phase(
            "phase-1",
            DevelopmentStatus::Completed,
            Some(VerificationStatus::Passed),
            Some(PhaseApproval::Pending),
            activity(),
            "2026-01-03 00:00",
        )
        .unwrap_err();
    assert!(error.contains("approval"));
    document
        .update_phase(
            "phase-1",
            DevelopmentStatus::Completed,
            Some(VerificationStatus::Passed),
            Some(PhaseApproval::Approved),
            activity(),
            "2026-01-03 00:00",
        )
        .unwrap();
    assert_eq!(document.phases[0].status, DevelopmentStatus::Completed);
    assert_eq!(document.overall_completion, 100);
}

#[test]
fn progress_writes_are_versioned_and_redacted() {
    let root = temp_root("redaction");
    let path = root.join("project.json");
    let mut document = document();
    document.phases[0].requirements[0].notes = "dummy-secret".to_string();
    document.write(&path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(!text.contains("dummy-secret"));
    assert!(text.contains("[REDACTED]"));
    let json: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(json["schema_version"].as_u64(), Some(1));

    let mut unsupported = document;
    unsupported.schema_version = 99;
    assert!(unsupported.validate().is_err());
    let _ = fs::remove_dir_all(root);
}

#[test]
fn progress_init_creates_a_starter_document() {
    let root = temp_root("init");
    let path = root.join("project.json");
    let output = ProcessCommand::new(env!("CARGO_BIN_EXE_whiplash"))
        .arg("progress")
        .arg("init")
        .arg("--project")
        .arg("whiplash")
        .arg("--out")
        .arg(&path)
        .arg("--timestamp")
        .arg("2026-01-01 00:00")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let document = ProgressDocument::read(&path).unwrap();
    assert_eq!(document.phases.len(), 8);
    assert_eq!(document.schema_version, 1);
    let _ = fs::remove_dir_all(root);
}
