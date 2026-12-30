pub use crate::backend::Provenance;
use crate::backend::{TokenUsage, ToolCall};
use crate::redact::Redactor;
use crate::task::{SCHEMA_VERSION, TaskSpec};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RunStatus {
    Running,
    Verified,
    Failed,
    Cancelled,
    TimedOut,
    PolicyDenied,
    LockConflict,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Manifest {
    pub schema_version: u32,
    pub run_id: String,
    pub task_id: String,
    pub provenance: Provenance,
    pub status: RunStatus,
    #[serde(default)]
    pub exit_code: i32,
    #[serde(default)]
    pub error: Option<String>,
    pub first_try_passed: bool,
    pub final_passed: bool,
    pub correction_turns: u32,
    pub acceptance_passed: bool,
    pub regression_passed: bool,
    pub scope_violations: u32,
    pub latency_ms: u64,
    pub tokens: TokenUsage,
    pub cost_usd: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TurnRecord {
    pub schema_version: u32,
    pub run_id: String,
    pub turn: u32,
    pub prompt: String,
    pub response: String,
    pub tool_calls: Vec<ToolCall>,
    pub patches: Vec<PathBuf>,
    pub usage: TokenUsage,
    pub acceptance_passed: bool,
    pub regression_passed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CheckRecord {
    pub schema_version: u32,
    pub name: String,
    pub command: String,
    pub exit_code: i32,
    pub passed: bool,
    pub stdout: String,
    pub stderr: String,
}

impl Manifest {
    /// Fail closed on any schema version the harness does not know how to read.
    pub fn validate_schema_version(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "unsupported manifest schema_version: {} (expected {})",
                self.schema_version, SCHEMA_VERSION
            ));
        }
        Ok(())
    }
}

impl TurnRecord {
    /// Fail closed on any schema version the harness does not know how to read.
    pub fn validate_schema_version(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "unsupported turn schema_version: {} (expected {})",
                self.schema_version, SCHEMA_VERSION
            ));
        }
        Ok(())
    }
}

pub struct Evidence {
    pub run_dir: PathBuf,
    pub manifest: Manifest,
}

impl Evidence {
    pub fn create(run_dir: &Path, task: &TaskSpec, provenance: Provenance) -> Result<Self, String> {
        fs::create_dir_all(run_dir)
            .map_err(|error| format!("cannot create run directory: {error}"))?;
        fs::create_dir_all(run_dir.join("checks"))
            .map_err(|error| format!("cannot create checks directory: {error}"))?;
        let run_id = run_dir
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("run")
            .to_string();
        let evidence = Self {
            run_dir: run_dir.to_path_buf(),
            manifest: Manifest {
                schema_version: SCHEMA_VERSION,
                run_id,
                task_id: task.id.clone(),
                provenance,
                status: RunStatus::Running,
                exit_code: 0,
                error: None,
                first_try_passed: false,
                final_passed: false,
                correction_turns: 0,
                acceptance_passed: false,
                regression_passed: false,
                scope_violations: 0,
                latency_ms: 0,
                tokens: TokenUsage::default(),
                cost_usd: None,
            },
        };
        write_atomic(&evidence.run_dir.join("turns.jsonl"), b"")?;
        evidence.write_manifest()?;
        Ok(evidence)
    }

    pub fn append_turn(&self, record: &TurnRecord) -> Result<(), String> {
        let redactor = Redactor::new();
        let mut record = record.clone();
        record.prompt = redactor.redact_text(&record.prompt);
        record.response = redactor.redact_text(&record.response);
        record.tool_calls = record
            .tool_calls
            .iter()
            .map(|call| ToolCall {
                name: call.name.clone(),
                arguments: redactor.redact_json(call.arguments.clone()),
            })
            .collect();
        record.patches = record
            .patches
            .iter()
            .map(|path| PathBuf::from(redactor.redact_text(&path.to_string_lossy())))
            .collect();
        let line = serde_json::to_string(&record)
            .map_err(|error| format!("cannot serialize turn: {error}"))?;
        let path = self.run_dir.join("turns.jsonl");
        let mut contents = match fs::read_to_string(&path) {
            Ok(contents) => contents,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(error) => return Err(format!("cannot read turns.jsonl: {error}")),
        };
        contents.push_str(&line);
        contents.push('\n');
        write_atomic(&path, contents.as_bytes())
    }

    pub fn write_check(&self, check: &CheckRecord) -> Result<(), String> {
        let redactor = Redactor::new();
        let mut check = check.clone();
        check.command = redactor.redact_text(&check.command);
        check.stdout = redactor.redact_text(&check.stdout);
        check.stderr = redactor.redact_text(&check.stderr);
        let path = self
            .run_dir
            .join("checks")
            .join(format!("{}.json", check.name));
        let json = serde_json::to_string_pretty(&check)
            .map_err(|error| format!("cannot serialize check: {error}"))?;
        write_atomic(&path, json.as_bytes())
    }

    pub fn write_json_file<T: Serialize>(&self, name: &str, value: &T) -> Result<(), String> {
        let value = serde_json::to_value(value)
            .map_err(|error| format!("cannot serialize {name}: {error}"))?;
        let value = Redactor::new().redact_json(value);
        let json = serde_json::to_string_pretty(&value)
            .map_err(|error| format!("cannot serialize {name}: {error}"))?;
        write_atomic(&self.run_dir.join(name), json.as_bytes())
    }

    pub fn write_plan<T: Serialize>(&self, value: &T) -> Result<(), String> {
        self.write_json_file("plan.json", value)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn finish(
        &mut self,
        status: RunStatus,
        first_try_passed: bool,
        final_passed: bool,
        correction_turns: u32,
        acceptance_passed: bool,
        regression_passed: bool,
        tokens: TokenUsage,
        latency_ms: u64,
    ) -> Result<(), String> {
        let exit_code = if status == RunStatus::Verified { 0 } else { 1 };
        self.finish_with_outcome(
            status,
            first_try_passed,
            final_passed,
            correction_turns,
            acceptance_passed,
            regression_passed,
            tokens,
            latency_ms,
            exit_code,
            None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn finish_with_outcome(
        &mut self,
        status: RunStatus,
        first_try_passed: bool,
        final_passed: bool,
        correction_turns: u32,
        acceptance_passed: bool,
        regression_passed: bool,
        tokens: TokenUsage,
        latency_ms: u64,
        exit_code: i32,
        error: Option<String>,
    ) -> Result<(), String> {
        self.manifest.status = status;
        self.manifest.exit_code = exit_code;
        self.manifest.error = error;
        self.manifest.first_try_passed = first_try_passed;
        self.manifest.final_passed = final_passed;
        self.manifest.correction_turns = correction_turns;
        self.manifest.acceptance_passed = acceptance_passed;
        self.manifest.regression_passed = regression_passed;
        self.manifest.tokens = tokens;
        self.manifest.latency_ms = latency_ms;
        self.write_manifest()
    }

    pub fn record_error(
        &mut self,
        status: RunStatus,
        exit_code: i32,
        error: &str,
    ) -> Result<(), String> {
        self.manifest.status = status;
        self.manifest.exit_code = exit_code;
        self.manifest.error = Some(error.to_string());
        self.write_manifest()
    }

    pub fn write_manifest(&self) -> Result<(), String> {
        let value = serde_json::to_value(&self.manifest)
            .map_err(|error| format!("cannot serialize manifest: {error}"))?;
        let value = Redactor::new().redact_json(value);
        let json = serde_json::to_string_pretty(&value)
            .map_err(|error| format!("cannot serialize manifest: {error}"))?;
        write_atomic(&self.run_dir.join("manifest.json"), json.as_bytes())
    }
}

pub fn write_atomic(path: &Path, contents: &[u8]) -> Result<(), String> {
    let redactor = Redactor::new();
    let findings = scan_artifact(path, contents, &redactor)?;
    if !findings.is_empty() {
        return Err(format!(
            "secret scan blocked artifact: {}",
            findings.join(", ")
        ));
    }
    let temporary = path.with_extension(format!("tmp-{}", std::process::id()));
    {
        let mut file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&temporary)
            .map_err(|error| format!("cannot create temporary file: {error}"))?;
        file.write_all(contents)
            .and_then(|_| file.sync_all())
            .map_err(|error| format!("cannot sync temporary file: {error}"))?;
    }
    #[cfg(windows)]
    if path.exists() {
        fs::remove_file(path).map_err(|error| format!("cannot replace destination: {error}"))?;
    }
    fs::rename(&temporary, path).map_err(|error| format!("cannot finalize atomic write: {error}"))
}

pub fn scan_artifact(
    path: &Path,
    contents: &[u8],
    redactor: &Redactor,
) -> Result<Vec<String>, String> {
    let extension = path.extension().and_then(|extension| extension.to_str());
    if extension == Some("json") {
        let value: Value = serde_json::from_slice(contents)
            .map_err(|error| format!("invalid JSON artifact {}: {error}", path.display()))?;
        Ok(redactor.scan_json(&value))
    } else if extension == Some("jsonl") {
        let text = String::from_utf8_lossy(contents);
        let mut findings = Vec::new();
        for line in text.lines().filter(|line| !line.trim().is_empty()) {
            let value: Value = serde_json::from_str(line)
                .map_err(|error| format!("invalid JSONL artifact {}: {error}", path.display()))?;
            findings.extend(redactor.scan_json(&value));
        }
        Ok(findings)
    } else {
        Ok(redactor.scan_text(&String::from_utf8_lossy(contents)))
    }
}

pub fn read_manifest(run_dir: &Path) -> Result<Manifest, String> {
    let path = run_dir.join("manifest.json");
    let text = fs::read_to_string(&path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let manifest: Manifest =
        serde_json::from_str(&text).map_err(|error| format!("invalid manifest JSON: {error}"))?;
    manifest.validate_schema_version()?;
    Ok(manifest)
}

/// Read `turns.jsonl`, rejecting any line whose schema version is unsupported.
pub fn read_turns(run_dir: &Path) -> Result<Vec<TurnRecord>, String> {
    let path = run_dir.join("turns.jsonl");
    let text = fs::read_to_string(&path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let mut turns = Vec::new();
    for (index, line) in text
        .lines()
        .filter(|line| !line.trim().is_empty())
        .enumerate()
    {
        let turn: TurnRecord = serde_json::from_str(line)
            .map_err(|error| format!("invalid turn JSON at line {}: {error}", index + 1))?;
        turn.validate_schema_version()?;
        turns.push(turn);
    }
    Ok(turns)
}
