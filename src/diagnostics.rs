use crate::evidence::{RunStatus, read_manifest, scan_artifact};
use crate::redact::Redactor;
use crate::task::SCHEMA_VERSION;
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize)]
pub struct DiagnosticsBundle {
    pub schema_version: u32,
    pub run_id: String,
    pub status: RunStatus,
    pub files: Vec<String>,
}

pub fn export(run_dir: &Path, output_dir: &Path) -> Result<PathBuf, String> {
    let manifest = read_manifest(run_dir)?;
    fs::create_dir_all(output_dir)
        .map_err(|error| format!("cannot create diagnostics directory: {error}"))?;
    let redactor = Redactor::new();
    let mut files = Vec::new();
    for name in ["manifest.json", "plan.json", "git.json", "turns.jsonl"] {
        let source = run_dir.join(name);
        if source.exists() {
            copy_redacted(&source, &output_dir.join(name), &redactor)?;
            files.push(name.to_string());
        }
    }
    let checks = run_dir.join("checks");
    if checks.exists() {
        for entry in fs::read_dir(checks)
            .map_err(|error| format!("cannot read checks directory: {error}"))?
        {
            let entry = entry.map_err(|error| format!("cannot read check entry: {error}"))?;
            if !entry
                .file_type()
                .map_err(|error| error.to_string())?
                .is_file()
            {
                continue;
            }
            let name = entry.file_name();
            let destination = output_dir.join("checks").join(&name);
            copy_redacted(&entry.path(), &destination, &redactor)?;
            files.push(format!("checks/{}", name.to_string_lossy()));
        }
    }
    let bundle = DiagnosticsBundle {
        schema_version: SCHEMA_VERSION,
        run_id: manifest.run_id,
        status: manifest.status,
        files,
    };
    let value = serde_json::to_value(bundle).map_err(|error| error.to_string())?;
    let value = redactor.redact_json(value);
    let json = serde_json::to_string_pretty(&value).map_err(|error| error.to_string())?;
    let bundle_path = output_dir.join("bundle.json");
    let findings = scan_artifact(&bundle_path, json.as_bytes(), &redactor)?;
    if !findings.is_empty() {
        return Err(format!(
            "secret scan blocked diagnostics: {}",
            findings.join(", ")
        ));
    }
    fs::write(bundle_path, json)
        .map_err(|error| format!("cannot write diagnostics bundle: {error}"))?;
    Ok(output_dir.to_path_buf())
}

fn copy_redacted(source: &Path, destination: &Path, redactor: &Redactor) -> Result<(), String> {
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("cannot create diagnostics parent: {error}"))?;
    }
    let text = fs::read_to_string(source)
        .map_err(|error| format!("cannot read {}: {error}", source.display()))?;
    let output = if source.extension().and_then(|extension| extension.to_str()) == Some("json") {
        let value: Value = serde_json::from_str(&text)
            .map_err(|error| format!("invalid JSON in {}: {error}", source.display()))?;
        serde_json::to_string_pretty(&redactor.redact_json(value))
            .map_err(|error| error.to_string())?
    } else if source.extension().and_then(|extension| extension.to_str()) == Some("jsonl") {
        let mut output = String::new();
        for line in text.lines().filter(|line| !line.trim().is_empty()) {
            let value: Value = serde_json::from_str(line)
                .map_err(|error| format!("invalid JSONL in {}: {error}", source.display()))?;
            output.push_str(
                &serde_json::to_string(&redactor.redact_json(value))
                    .map_err(|error| error.to_string())?,
            );
            output.push('\n');
        }
        output
    } else {
        redactor.redact_text(&text)
    };
    let findings = scan_artifact(destination, output.as_bytes(), redactor)?;
    if !findings.is_empty() {
        return Err(format!(
            "secret scan blocked diagnostics: {}",
            findings.join(", ")
        ));
    }
    fs::write(destination, output)
        .map_err(|error| format!("cannot write {}: {error}", destination.display()))
}
