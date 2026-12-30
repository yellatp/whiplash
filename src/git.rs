use crate::policy;
use crate::task::SCHEMA_VERSION;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::{Command, Output};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GitSnapshot {
    pub schema_version: u32,
    pub is_repo: bool,
    pub branch: Option<String>,
    pub status: String,
    pub diff: String,
    pub error: Option<String>,
}

pub fn capture(repository: &Path) -> GitSnapshot {
    let status = match run_git(repository, &["status", "--short", "--branch"]) {
        Ok(output) if output.status.success() => output,
        Ok(output) => {
            return GitSnapshot {
                schema_version: SCHEMA_VERSION,
                is_repo: false,
                branch: None,
                status: String::from_utf8_lossy(&output.stdout).into_owned(),
                diff: String::new(),
                error: Some("not a Git repository".to_string()),
            };
        }
        Err(error) => {
            return GitSnapshot {
                schema_version: SCHEMA_VERSION,
                is_repo: false,
                branch: None,
                status: String::new(),
                diff: String::new(),
                error: Some(error),
            };
        }
    };
    let status_text = String::from_utf8_lossy(&status.stdout).into_owned();
    let branch = status_text
        .lines()
        .next()
        .and_then(|line| line.strip_prefix("## ").map(|branch| branch.to_string()));
    let diff = run_git(repository, &["diff", "--no-ext-diff"])
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        .unwrap_or_default();
    GitSnapshot {
        schema_version: SCHEMA_VERSION,
        is_repo: true,
        branch,
        status: status_text,
        diff,
        error: None,
    }
}

fn run_git(repository: &Path, arguments: &[&str]) -> Result<Output, String> {
    let mut command = Command::new("git");
    command.arg("-C").arg(repository).args(arguments);
    command.env_clear();
    for (key, value) in policy::scrubbed_env() {
        command.env(key, value);
    }
    command.output().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "whiplash-git-{label}-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn non_repository_is_reported_without_failing() {
        let directory = temp_dir("plain");
        let snapshot = capture(&directory);
        assert!(!snapshot.is_repo);
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn git_repository_status_is_captured() {
        let directory = temp_dir("repo");
        let output = Command::new("git")
            .arg("init")
            .current_dir(&directory)
            .output()
            .unwrap();
        assert!(output.status.success());
        let snapshot = capture(&directory);
        assert!(snapshot.is_repo);
        let _ = fs::remove_dir_all(directory);
    }
}
