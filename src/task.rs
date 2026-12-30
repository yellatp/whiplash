use crate::context::ContextConfig;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ModelProfile {
    pub schema_version: u32,
    pub name: String,
    pub temperature: f32,
    pub max_tokens: u32,
}

impl Default for ModelProfile {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            name: "mock".to_string(),
            temperature: 0.0,
            max_tokens: 256,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalMode {
    #[default]
    Manual,
    RiskBased,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PolicyConfig {
    pub schema_version: u32,
    pub approval_mode: ApprovalMode,
    pub allowed_paths: Vec<String>,
    #[serde(default = "default_command_allowlist")]
    pub command_allowlist: Vec<String>,
    #[serde(default = "default_command_denylist")]
    pub command_denylist: Vec<String>,
    #[serde(default = "default_excluded_paths")]
    pub excluded_paths: Vec<String>,
    #[serde(default = "default_command_timeout_ms")]
    pub command_timeout_ms: u64,
    /// Run acceptance and regression checks concurrently.
    #[serde(default)]
    pub parallel_checks: bool,
}

fn default_command_allowlist() -> Vec<String> {
    vec![
        "python".to_string(),
        "python3".to_string(),
        "cargo".to_string(),
        "git".to_string(),
    ]
}

fn default_command_denylist() -> Vec<String> {
    vec![
        "rm".to_string(),
        "del".to_string(),
        "remove".to_string(),
        "shutdown".to_string(),
        "curl".to_string(),
        "wget".to_string(),
    ]
}

fn default_excluded_paths() -> Vec<String> {
    vec![
        ".env".to_string(),
        ".env.*".to_string(),
        ".ssh".to_string(),
        ".aws".to_string(),
        ".git-credentials".to_string(),
    ]
}

fn default_command_timeout_ms() -> u64 {
    30_000
}

impl Default for PolicyConfig {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            approval_mode: ApprovalMode::Manual,
            allowed_paths: vec!["**".to_string()],
            command_allowlist: default_command_allowlist(),
            command_denylist: default_command_denylist(),
            excluded_paths: default_excluded_paths(),
            command_timeout_ms: default_command_timeout_ms(),
            parallel_checks: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TaskSpec {
    pub schema_version: u32,
    pub id: String,
    pub prompt: String,
    pub fixture: PathBuf,
    pub accept: String,
    pub regression: String,
    pub max_followups: u32,
    pub model_profile: ModelProfile,
    pub policy: PolicyConfig,
    #[serde(default)]
    pub context: ContextConfig,
    #[serde(default)]
    pub skills: Vec<PathBuf>,
    /// Auto-select relevant workspace files for the prompt instead of sending
    /// the full declared context every turn.
    #[serde(default)]
    pub selective: bool,
}

impl TaskSpec {
    pub fn new(
        id: String,
        prompt: String,
        fixture: PathBuf,
        accept: String,
        regression: String,
    ) -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            id,
            prompt,
            fixture,
            accept,
            regression,
            max_followups: 1,
            model_profile: ModelProfile::default(),
            policy: PolicyConfig::default(),
            context: ContextConfig::default(),
            skills: Vec::new(),
            selective: false,
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "unsupported task schema_version: {}",
                self.schema_version
            ));
        }
        if self.id.trim().is_empty() {
            return Err("task id is required".to_string());
        }
        if self.prompt.trim().is_empty() {
            return Err("task prompt is required".to_string());
        }
        if self.fixture.as_os_str().is_empty() {
            return Err("task fixture path is required".to_string());
        }
        if self.accept.trim().is_empty() || self.regression.trim().is_empty() {
            return Err("acceptance and regression commands are required".to_string());
        }
        if self.policy.schema_version != SCHEMA_VERSION {
            return Err("unsupported policy schema_version".to_string());
        }
        if self.policy.command_timeout_ms == 0 {
            return Err("command timeout must be greater than zero".to_string());
        }
        self.context.validate()?;
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Directive {
    pub schema_version: u32,
    pub task_id: String,
    pub summary: String,
    pub files: Vec<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Compilation {
    pub schema_version: u32,
    pub task_id: String,
    pub directive: Directive,
    pub steps: Vec<String>,
}

pub fn compile(task: &TaskSpec) -> Compilation {
    Compilation {
        schema_version: SCHEMA_VERSION,
        task_id: task.id.clone(),
        directive: Directive {
            schema_version: SCHEMA_VERSION,
            task_id: task.id.clone(),
            summary: task.prompt.clone(),
            files: Vec::new(),
        },
        steps: vec![
            "Inspect the isolated fixture".to_string(),
            "Apply the backend patch".to_string(),
            "Run acceptance and regression checks".to_string(),
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn task() -> TaskSpec {
        TaskSpec::new(
            "login-api".to_string(),
            "Fix the login API".to_string(),
            PathBuf::from("fixtures/login_api"),
            "true".to_string(),
            "true".to_string(),
        )
    }

    #[test]
    fn task_contracts_are_versioned() {
        let task = task();
        assert_eq!(task.schema_version, SCHEMA_VERSION);
        assert_eq!(task.model_profile.schema_version, SCHEMA_VERSION);
        assert_eq!(task.policy.schema_version, SCHEMA_VERSION);
        assert!(task.validate().is_ok());
        assert_eq!(compile(&task).schema_version, SCHEMA_VERSION);
    }

    #[test]
    fn unsupported_schema_is_rejected() {
        let mut task = task();
        task.schema_version = SCHEMA_VERSION + 1;
        assert!(task.validate().is_err());
    }
}
