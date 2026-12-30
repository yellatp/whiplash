use crate::context::{self, JsonContextSelection, MarkdownContextSection};
use crate::evidence::{scan_artifact, write_atomic};
use crate::redact::Redactor;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::str::FromStr;

pub const PROGRESS_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DevelopmentStatus {
    #[default]
    NotStarted,
    InProgress,
    Completed,
    Testing,
    Blocked,
    Failed,
    OnHold,
    Skipped,
}

impl DevelopmentStatus {
    pub fn label(self) -> &'static str {
        match self {
            Self::NotStarted => "NOT_STARTED",
            Self::InProgress => "IN_PROGRESS",
            Self::Completed => "COMPLETED",
            Self::Testing => "TESTING",
            Self::Blocked => "BLOCKED",
            Self::Failed => "FAILED",
            Self::OnHold => "ON_HOLD",
            Self::Skipped => "SKIPPED",
        }
    }

    fn is_done(self) -> bool {
        matches!(self, Self::Completed | Self::Skipped)
    }
}

impl FromStr for DevelopmentStatus {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().replace('-', "_").as_str() {
            "not_started" => Ok(Self::NotStarted),
            "in_progress" => Ok(Self::InProgress),
            "completed" => Ok(Self::Completed),
            "testing" => Ok(Self::Testing),
            "blocked" => Ok(Self::Blocked),
            "failed" => Ok(Self::Failed),
            "on_hold" => Ok(Self::OnHold),
            "skipped" => Ok(Self::Skipped),
            _ => Err(format!("unknown development status: {value}")),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Low,
    #[default]
    Medium,
    High,
    Critical,
}

impl Priority {
    pub fn label(self) -> &'static str {
        match self {
            Self::Low => "LOW",
            Self::Medium => "MEDIUM",
            Self::High => "HIGH",
            Self::Critical => "CRITICAL",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum VerificationStatus {
    #[default]
    Pending,
    Passed,
    Failed,
    NotRun,
}

impl VerificationStatus {
    pub fn label(self) -> &'static str {
        match self {
            Self::Pending => "PENDING",
            Self::Passed => "PASSED",
            Self::Failed => "FAILED",
            Self::NotRun => "NOT_RUN",
        }
    }
}

impl FromStr for VerificationStatus {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().replace('-', "_").as_str() {
            "pending" => Ok(Self::Pending),
            "passed" | "pass" => Ok(Self::Passed),
            "failed" | "fail" => Ok(Self::Failed),
            "not_run" => Ok(Self::NotRun),
            _ => Err(format!("unknown verification status: {value}")),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PhaseApproval {
    #[default]
    Pending,
    Approved,
    Rejected,
}

impl PhaseApproval {
    pub fn label(self) -> &'static str {
        match self {
            Self::Pending => "PENDING",
            Self::Approved => "APPROVED",
            Self::Rejected => "REJECTED",
        }
    }
}

impl FromStr for PhaseApproval {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().as_str() {
            "pending" => Ok(Self::Pending),
            "approved" | "approve" => Ok(Self::Approved),
            "rejected" | "reject" => Ok(Self::Rejected),
            _ => Err(format!("unknown phase approval: {value}")),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TestResult {
    Pass,
    Fail,
    #[default]
    NotRun,
}

impl TestResult {
    pub fn label(self) -> &'static str {
        match self {
            Self::Pass => "PASS",
            Self::Fail => "FAIL",
            Self::NotRun => "NOT_RUN",
        }
    }
}

impl FromStr for TestResult {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value.trim().to_ascii_lowercase().replace('-', "_").as_str() {
            "pass" | "passed" => Ok(Self::Pass),
            "fail" | "failed" => Ok(Self::Fail),
            "not_run" => Ok(Self::NotRun),
            _ => Err(format!("unknown test result: {value}")),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RequirementProgress {
    pub id: String,
    pub scope: String,
    pub status: DevelopmentStatus,
    pub priority: Priority,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub implementation_files: Vec<String>,
    #[serde(default)]
    pub acceptance_criteria: Vec<String>,
    pub verification: VerificationStatus,
    #[serde(default)]
    pub notes: String,
}

impl RequirementProgress {
    pub fn new(id: impl Into<String>, scope: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            scope: scope.into(),
            status: DevelopmentStatus::NotStarted,
            priority: Priority::High,
            dependencies: Vec::new(),
            implementation_files: Vec::new(),
            acceptance_criteria: Vec::new(),
            verification: VerificationStatus::Pending,
            notes: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PhaseProgress {
    pub id: String,
    pub name: String,
    pub objective: String,
    pub status: DevelopmentStatus,
    #[serde(default)]
    pub start_date: Option<String>,
    #[serde(default)]
    pub completion_date: Option<String>,
    #[serde(default)]
    pub completion: u8,
    pub verification: VerificationStatus,
    pub approval: PhaseApproval,
    #[serde(default)]
    pub requirements: Vec<RequirementProgress>,
}

impl PhaseProgress {
    pub fn new(
        id: impl Into<String>,
        name: impl Into<String>,
        objective: impl Into<String>,
    ) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            objective: objective.into(),
            status: DevelopmentStatus::NotStarted,
            start_date: None,
            completion_date: None,
            completion: 0,
            verification: VerificationStatus::Pending,
            approval: PhaseApproval::Pending,
            requirements: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct ActivityInput {
    pub action: String,
    #[serde(default)]
    pub files_modified: Vec<String>,
    pub changes_made: String,
    pub tests_performed: String,
    pub test_result: TestResult,
    #[serde(default)]
    pub blockers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ActivityRecord {
    pub update: u32,
    pub date: String,
    pub phase: String,
    pub requirement: String,
    pub action: String,
    #[serde(default)]
    pub files_modified: Vec<String>,
    pub changes_made: String,
    pub tests_performed: String,
    pub test_result: TestResult,
    pub status_before: DevelopmentStatus,
    pub status_after: DevelopmentStatus,
    #[serde(default)]
    pub blockers: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct IssueRecord {
    pub id: String,
    pub description: String,
    pub severity: String,
    pub status: String,
    pub resolution: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct CurrentImplementation {
    pub active_phase: String,
    pub active_requirement: Option<String>,
    pub current_task: String,
    pub last_completed_requirement: Option<String>,
    pub next_requirement: Option<String>,
    pub current_blockers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PhaseCompletionReport {
    pub phase: String,
    pub requirements_total: usize,
    pub completed: usize,
    pub pending: usize,
    pub failed: usize,
    pub blocked: usize,
    pub completion: u8,
    pub phase_verification: VerificationStatus,
    pub phase_approval: PhaseApproval,
    pub next_phase: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct NextAction {
    pub immediate_next_step: String,
    pub expected_outcome: String,
    pub agent_instructions: String,
}

impl Default for NextAction {
    fn default() -> Self {
        Self {
            immediate_next_step: String::new(),
            expected_outcome: String::new(),
            agent_instructions: default_agent_instructions().to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ProgressDocument {
    pub schema_version: u32,
    pub project_name: String,
    pub current_phase: String,
    pub overall_status: DevelopmentStatus,
    pub overall_completion: u8,
    pub last_updated: String,
    pub active_agent: String,
    pub phases: Vec<PhaseProgress>,
    #[serde(default)]
    pub activity_log: Vec<ActivityRecord>,
    #[serde(default)]
    pub current_implementation: CurrentImplementation,
    #[serde(default)]
    pub issues: Vec<IssueRecord>,
    #[serde(default)]
    pub pending_work: Vec<String>,
    #[serde(default)]
    pub phase_reports: Vec<PhaseCompletionReport>,
    #[serde(default)]
    pub next_action: NextAction,
}

impl ProgressDocument {
    pub fn new(
        project_name: impl Into<String>,
        phases: Vec<PhaseProgress>,
        active_agent: impl Into<String>,
        timestamp: impl Into<String>,
    ) -> Self {
        let current_phase = phases
            .first()
            .map(|phase| phase.id.clone())
            .unwrap_or_default();
        let mut document = Self {
            schema_version: PROGRESS_SCHEMA_VERSION,
            project_name: project_name.into(),
            current_phase,
            overall_status: DevelopmentStatus::NotStarted,
            overall_completion: 0,
            last_updated: timestamp.into(),
            active_agent: active_agent.into(),
            phases,
            activity_log: Vec::new(),
            current_implementation: CurrentImplementation::default(),
            issues: Vec::new(),
            pending_work: Vec::new(),
            phase_reports: Vec::new(),
            next_action: NextAction::default(),
        };
        document.refresh();
        document
    }

    pub fn read(path: &Path) -> Result<Self, String> {
        let text = fs::read_to_string(path)
            .map_err(|error| format!("cannot read progress {}: {error}", path.display()))?;
        let mut document: Self = serde_json::from_str(&text)
            .map_err(|error| format!("invalid progress JSON: {error}"))?;
        document.validate()?;
        document.refresh();
        Ok(document)
    }

    pub fn write(&self, path: &Path) -> Result<(), String> {
        let document = self.prepared()?;
        let value = serde_json::to_value(&document)
            .map_err(|error| format!("cannot serialize progress: {error}"))?;
        let value = Redactor::new().redact_json(value);
        let json = serde_json::to_string_pretty(&value)
            .map_err(|error| format!("cannot serialize progress: {error}"))?;
        create_parent(path)?;
        write_atomic(path, json.as_bytes())
    }

    pub fn redacted_value(&self) -> Result<Value, String> {
        let document = self.prepared()?;
        let value = serde_json::to_value(&document)
            .map_err(|error| format!("cannot serialize progress: {error}"))?;
        Ok(Redactor::new().redact_json(value))
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != PROGRESS_SCHEMA_VERSION {
            return Err(format!(
                "unsupported progress schema_version: {}",
                self.schema_version
            ));
        }
        if self.project_name.trim().is_empty() {
            return Err("project name is required".to_string());
        }
        let mut phase_ids = HashSet::new();
        let mut requirement_ids = HashSet::new();
        for phase in &self.phases {
            if phase.id.trim().is_empty() {
                return Err("phase id is required".to_string());
            }
            if !phase_ids.insert(phase.id.clone()) {
                return Err(format!("duplicate phase id: {}", phase.id));
            }
            if phase.completion > 100 {
                return Err(format!("phase completion exceeds 100: {}", phase.id));
            }
            for requirement in &phase.requirements {
                if requirement.id.trim().is_empty() {
                    return Err(format!("requirement id is required in {}", phase.id));
                }
                if !requirement_ids.insert(requirement.id.clone()) {
                    return Err(format!("duplicate requirement id: {}", requirement.id));
                }
            }
        }
        for phase in &self.phases {
            for requirement in &phase.requirements {
                for dependency in &requirement.dependencies {
                    if !requirement_ids.contains(dependency) {
                        return Err(format!(
                            "requirement {} has unknown dependency {}",
                            requirement.id, dependency
                        ));
                    }
                }
            }
        }
        if !self.current_phase.is_empty() && !phase_ids.contains(&self.current_phase) {
            return Err(format!("unknown current phase: {}", self.current_phase));
        }
        if self.overall_completion > 100 {
            return Err("overall completion exceeds 100".to_string());
        }
        Ok(())
    }

    pub fn refresh(&mut self) {
        if self.current_phase.is_empty() {
            self.current_phase = self
                .phases
                .first()
                .map(|phase| phase.id.clone())
                .unwrap_or_default();
        }
        for phase in &mut self.phases {
            phase.completion = phase_completion(phase);
        }
        self.overall_completion = overall_completion(&self.phases);
        self.overall_status = overall_status(&self.phases);
        self.current_implementation =
            current_implementation(&self.phases, &self.current_phase, &self.issues);
        self.pending_work = pending_work(&self.phases);
        self.phase_reports = phase_reports(&self.phases);
        self.next_action = next_action(
            &self.current_implementation,
            &self.phases,
            &self.current_phase,
        );
    }

    pub fn update_requirement(
        &mut self,
        phase_id: &str,
        requirement_id: &str,
        status: DevelopmentStatus,
        verification: Option<VerificationStatus>,
        activity: ActivityInput,
        timestamp: &str,
    ) -> Result<(), String> {
        let phase_index = self
            .phases
            .iter()
            .position(|phase| phase.id == phase_id)
            .ok_or_else(|| format!("unknown phase: {phase_id}"))?;
        let requirement_index = self.phases[phase_index]
            .requirements
            .iter()
            .position(|requirement| requirement.id == requirement_id)
            .ok_or_else(|| format!("unknown requirement: {requirement_id}"))?;
        let current_verification = verification
            .unwrap_or(self.phases[phase_index].requirements[requirement_index].verification);
        if status == DevelopmentStatus::Completed
            && current_verification != VerificationStatus::Passed
        {
            return Err(format!(
                "cannot complete {} until verification is passed",
                requirement_id
            ));
        }
        let before = self.phases[phase_index].requirements[requirement_index].status;
        self.phases[phase_index].requirements[requirement_index].status = status;
        self.phases[phase_index].requirements[requirement_index].verification =
            current_verification;
        self.recompute_phase_status(phase_index, timestamp);
        let after = self.phases[phase_index].requirements[requirement_index].status;
        self.append_activity(phase_id, requirement_id, before, after, activity, timestamp);
        self.last_updated = timestamp.to_string();
        self.refresh();
        Ok(())
    }

    pub fn update_phase(
        &mut self,
        phase_id: &str,
        status: DevelopmentStatus,
        verification: Option<VerificationStatus>,
        approval: Option<PhaseApproval>,
        activity: ActivityInput,
        timestamp: &str,
    ) -> Result<(), String> {
        let phase_index = self
            .phases
            .iter()
            .position(|phase| phase.id == phase_id)
            .ok_or_else(|| format!("unknown phase: {phase_id}"))?;
        if let Some(verification) = verification {
            self.phases[phase_index].verification = verification;
        }
        if let Some(approval) = approval {
            self.phases[phase_index].approval = approval;
        }
        if status == DevelopmentStatus::Completed {
            let phase = &self.phases[phase_index];
            if phase
                .requirements
                .iter()
                .any(|requirement| !requirement.status.is_done())
            {
                return Err(format!(
                    "cannot complete {} with pending requirements",
                    phase_id
                ));
            }
            if phase.verification != VerificationStatus::Passed
                || phase.approval != PhaseApproval::Approved
            {
                return Err(format!(
                    "cannot complete {} until verification and approval pass",
                    phase_id
                ));
            }
        }
        let before = self.phases[phase_index].status;
        self.phases[phase_index].status = status;
        self.phases[phase_index].completion_date = if status == DevelopmentStatus::Completed {
            Some(timestamp.to_string())
        } else {
            None
        };
        self.append_activity(phase_id, "phase", before, status, activity, timestamp);
        self.last_updated = timestamp.to_string();
        self.refresh();
        Ok(())
    }

    pub fn render_markdown(&self) -> Result<String, String> {
        let document = self.prepared()?;
        let mut output = String::new();
        line(&mut output, "# Project Development Progress");
        line(&mut output, "");
        line(
            &mut output,
            "Purpose: Central tracking document for AI-assisted project development.",
        );
        line(
            &mut output,
            "The AI coding agent must update this document after every implementation phase and requirement.",
        );
        line(&mut output, "");
        line(&mut output, "## 1. Project Overview");
        line(&mut output, "");
        line(&mut output, "| Property | Value |");
        line(&mut output, "|---|---|");
        for (property, value) in [
            ("Project Name", document.project_name.clone()),
            ("Current Phase", document.current_phase.clone()),
            (
                "Overall Status",
                document.overall_status.label().to_string(),
            ),
            (
                "Overall Completion",
                format!("{}%", document.overall_completion),
            ),
            ("Last Updated", document.last_updated.clone()),
            ("Active Agent", document.active_agent.clone()),
        ] {
            line(
                &mut output,
                format!("| {property} | {} |", markdown_text(&value)),
            );
        }
        line(&mut output, "");
        line(&mut output, "## 2. Development Status");
        line(&mut output, "");
        for (status, meaning) in [
            (
                DevelopmentStatus::NotStarted,
                "Implementation has not started",
            ),
            (DevelopmentStatus::InProgress, "Currently being implemented"),
            (DevelopmentStatus::Completed, "Implementation finished"),
            (DevelopmentStatus::Testing, "Under verification/testing"),
            (
                DevelopmentStatus::Blocked,
                "Cannot proceed due to a blocker",
            ),
            (
                DevelopmentStatus::Failed,
                "Implementation or verification failed",
            ),
            (DevelopmentStatus::OnHold, "Intentionally paused"),
            (
                DevelopmentStatus::Skipped,
                "Requirement intentionally excluded",
            ),
        ] {
            line(&mut output, format!("- `{}` — {meaning}", status.label()));
        }
        line(&mut output, "");
        line(&mut output, "## 3. Phase Overview");
        line(&mut output, "");
        line(&mut output, "| Phase | Name | Status | Completion |");
        line(&mut output, "|---|---|---|---|");
        for phase in &document.phases {
            line(
                &mut output,
                format!(
                    "| {} | {} | `{}` | {}% |",
                    markdown_text(&phase.id),
                    markdown_text(&phase.name),
                    phase.status.label(),
                    phase.completion
                ),
            );
        }
        line(&mut output, "");
        line(&mut output, "## 4. Current Phase Details");
        line(&mut output, "");
        if let Some(phase) = document
            .phases
            .iter()
            .find(|phase| phase.id == document.current_phase)
            .or_else(|| document.phases.first())
        {
            line(&mut output, format!("### {} — {}", phase.id, phase.name));
            line(&mut output, "");
            line(&mut output, format!("Phase Objective: {}", phase.objective));
            line(&mut output, "");
            line(
                &mut output,
                format!("Phase Status: `{}`", phase.status.label()),
            );
            line(&mut output, "");
            line(
                &mut output,
                format!(
                    "Start Date: {}",
                    phase.start_date.as_deref().unwrap_or("Pending")
                ),
            );
            line(
                &mut output,
                format!(
                    "Completion Date: {}",
                    phase.completion_date.as_deref().unwrap_or("Pending")
                ),
            );
            line(&mut output, "");
            line(&mut output, "Requirements");
            for requirement in &phase.requirements {
                line(&mut output, "");
                line(
                    &mut output,
                    format!("#### {} — {}", requirement.id, requirement.scope),
                );
                line(&mut output, "");
                line(
                    &mut output,
                    format!("Status: `{}`", requirement.status.label()),
                );
                line(
                    &mut output,
                    format!("Priority: {}", requirement.priority.label()),
                );
                line(
                    &mut output,
                    format!(
                        "Dependencies: {}",
                        join_or(&requirement.dependencies, "None")
                    ),
                );
                line(
                    &mut output,
                    format!(
                        "Implementation Files: {}",
                        join_or(&requirement.implementation_files, "Pending")
                    ),
                );
                line(&mut output, "Acceptance Criteria:");
                if requirement.acceptance_criteria.is_empty() {
                    line(&mut output, "- Pending");
                } else {
                    for criterion in &requirement.acceptance_criteria {
                        line(&mut output, format!("- {}", criterion));
                    }
                }
                line(
                    &mut output,
                    format!("Verification: {}", requirement.verification.label()),
                );
                line(
                    &mut output,
                    format!(
                        "Notes: {}",
                        if requirement.notes.is_empty() {
                            "None"
                        } else {
                            &requirement.notes
                        }
                    ),
                );
            }
        } else {
            line(&mut output, "No phases configured.");
        }
        line(&mut output, "");
        line(&mut output, "## 5. Implementation Activity Log");
        line(&mut output, "");
        if document.activity_log.is_empty() {
            line(&mut output, "None");
        } else {
            for activity in &document.activity_log {
                line(&mut output, format!("### Update #{:03}", activity.update));
                line(&mut output, "");
                line(&mut output, format!("Date: {}", activity.date));
                line(&mut output, format!("Phase: {}", activity.phase));
                line(
                    &mut output,
                    format!("Requirement: {}", activity.requirement),
                );
                line(&mut output, format!("Action: {}", activity.action));
                line(
                    &mut output,
                    format!(
                        "Files Modified: {}",
                        join_or(&activity.files_modified, "None")
                    ),
                );
                line(
                    &mut output,
                    format!("Changes Made: {}", activity.changes_made),
                );
                line(
                    &mut output,
                    format!("Tests Performed: {}", activity.tests_performed),
                );
                line(
                    &mut output,
                    format!("Test Result: {}", activity.test_result.label()),
                );
                line(
                    &mut output,
                    format!("Status Before: `{}`", activity.status_before.label()),
                );
                line(
                    &mut output,
                    format!("Status After: `{}`", activity.status_after.label()),
                );
                line(
                    &mut output,
                    format!("Blockers: {}", join_or(&activity.blockers, "None")),
                );
                line(&mut output, "");
            }
        }
        line(&mut output, "## 6. Current Implementation");
        line(&mut output, "");
        let current = &document.current_implementation;
        line(
            &mut output,
            format!("Active Phase: {}", current.active_phase),
        );
        line(
            &mut output,
            format!(
                "Active Requirement: {}",
                current.active_requirement.as_deref().unwrap_or("None")
            ),
        );
        line(
            &mut output,
            format!("Current Task: {}", current.current_task),
        );
        line(
            &mut output,
            format!(
                "Last Completed Requirement: {}",
                current
                    .last_completed_requirement
                    .as_deref()
                    .unwrap_or("None")
            ),
        );
        line(
            &mut output,
            format!(
                "Next Requirement: {}",
                current.next_requirement.as_deref().unwrap_or("None")
            ),
        );
        line(
            &mut output,
            format!(
                "Current Blockers: {}",
                if current.current_blockers.is_empty() {
                    "None".to_string()
                } else {
                    current.current_blockers.join(", ")
                }
            ),
        );
        line(&mut output, "");
        line(&mut output, "## 7. Issues & Blockers");
        line(&mut output, "");
        line(
            &mut output,
            "| ID | Description | Severity | Status | Resolution |",
        );
        line(&mut output, "|---|---|---|---|---|");
        if document.issues.is_empty() {
            line(&mut output, "| BLOCK-001 | None | - | - | - |");
        } else {
            for issue in &document.issues {
                line(
                    &mut output,
                    format!(
                        "| {} | {} | {} | {} | {} |",
                        markdown_text(&issue.id),
                        markdown_text(&issue.description),
                        markdown_text(&issue.severity),
                        markdown_text(&issue.status),
                        markdown_text(&issue.resolution)
                    ),
                );
            }
        }
        line(&mut output, "");
        line(&mut output, "## 8. Pending Work");
        line(&mut output, "");
        if document.pending_work.is_empty() {
            line(&mut output, "None");
        } else {
            for item in &document.pending_work {
                line(&mut output, format!("- {}", item));
            }
        }
        line(&mut output, "");
        line(&mut output, "## 9. Phase Completion Report");
        line(&mut output, "");
        line(
            &mut output,
            "| Phase | Requirements Total | Completed | Pending | Failed | Blocked | Completion | Verification | Approval | Next Phase |",
        );
        line(&mut output, "|---|---|---|---|---|---|---|---|---|---|");
        for report in &document.phase_reports {
            line(
                &mut output,
                format!(
                    "| {} | {} | {} | {} | {} | {} | {}% | {} | {} | {} |",
                    report.phase,
                    report.requirements_total,
                    report.completed,
                    report.pending,
                    report.failed,
                    report.blocked,
                    report.completion,
                    report.phase_verification.label(),
                    report.phase_approval.label(),
                    report.next_phase.as_deref().unwrap_or("None")
                ),
            );
        }
        line(&mut output, "");
        line(&mut output, "## 10. Next Action");
        line(&mut output, "");
        line(
            &mut output,
            format!(
                "Immediate Next Step: {}",
                document.next_action.immediate_next_step
            ),
        );
        line(
            &mut output,
            format!(
                "Expected Outcome: {}",
                document.next_action.expected_outcome
            ),
        );
        line(
            &mut output,
            format!(
                "Agent Instructions: {}",
                document.next_action.agent_instructions
            ),
        );
        line(&mut output, "");
        Ok(Redactor::new().redact_text(&output))
    }

    pub fn export_markdown(&self, path: &Path) -> Result<(), String> {
        let markdown = self.render_markdown()?;
        Self::write_markdown(path, &markdown)
    }

    pub fn scoped_value(&self, selectors: &[String]) -> Result<Vec<JsonContextSelection>, String> {
        let value = self.redacted_value()?;
        context::project_json_value(&value, selectors)
    }

    pub fn scoped_markdown(
        &self,
        selectors: &[String],
    ) -> Result<Vec<MarkdownContextSection>, String> {
        let markdown = self.render_markdown()?;
        context::project_markdown(&markdown, selectors)
    }

    pub fn export_markdown_sections(
        &self,
        path: &Path,
        selectors: &[String],
    ) -> Result<(), String> {
        let sections = self.scoped_markdown(selectors)?;
        let markdown = sections
            .iter()
            .map(|section| section.content.as_str())
            .collect::<Vec<_>>()
            .join("\n\n");
        Self::write_markdown(path, &markdown)
    }

    fn write_markdown(path: &Path, markdown: &str) -> Result<(), String> {
        let redactor = Redactor::new();
        let markdown = redactor.redact_text(markdown);
        let findings = scan_artifact(path, markdown.as_bytes(), &redactor)?;
        if !findings.is_empty() {
            return Err(format!(
                "secret scan blocked progress export: {}",
                findings.join(", ")
            ));
        }
        create_parent(path)?;
        write_atomic(path, markdown.as_bytes())
    }

    fn prepared(&self) -> Result<Self, String> {
        let mut document = self.clone();
        document.refresh();
        document.validate()?;
        Ok(document)
    }

    fn recompute_phase_status(&mut self, phase_index: usize, timestamp: &str) {
        let phase = &mut self.phases[phase_index];
        if phase.requirements.is_empty() {
            return;
        }
        let status = if phase
            .requirements
            .iter()
            .any(|requirement| requirement.status == DevelopmentStatus::Failed)
            || phase.verification == VerificationStatus::Failed
        {
            DevelopmentStatus::Failed
        } else if phase
            .requirements
            .iter()
            .any(|requirement| requirement.status == DevelopmentStatus::Blocked)
        {
            DevelopmentStatus::Blocked
        } else if phase
            .requirements
            .iter()
            .any(|requirement| requirement.status == DevelopmentStatus::InProgress)
        {
            DevelopmentStatus::InProgress
        } else if phase
            .requirements
            .iter()
            .any(|requirement| requirement.status == DevelopmentStatus::Testing)
        {
            DevelopmentStatus::Testing
        } else if phase
            .requirements
            .iter()
            .all(|requirement| requirement.status.is_done())
        {
            if phase.verification != VerificationStatus::Passed
                || phase.approval != PhaseApproval::Approved
            {
                DevelopmentStatus::Testing
            } else {
                DevelopmentStatus::Completed
            }
        } else if phase
            .requirements
            .iter()
            .any(|requirement| requirement.status == DevelopmentStatus::OnHold)
        {
            DevelopmentStatus::OnHold
        } else {
            DevelopmentStatus::NotStarted
        };
        phase.status = status;
        phase.completion_date = if status == DevelopmentStatus::Completed {
            Some(timestamp.to_string())
        } else {
            None
        };
    }

    fn append_activity(
        &mut self,
        phase: &str,
        requirement: &str,
        before: DevelopmentStatus,
        after: DevelopmentStatus,
        activity: ActivityInput,
        timestamp: &str,
    ) {
        let update = self
            .activity_log
            .iter()
            .map(|record| record.update)
            .max()
            .unwrap_or(0)
            + 1;
        self.activity_log.push(ActivityRecord {
            update,
            date: timestamp.to_string(),
            phase: phase.to_string(),
            requirement: requirement.to_string(),
            action: activity.action,
            files_modified: activity.files_modified,
            changes_made: activity.changes_made,
            tests_performed: activity.tests_performed,
            test_result: activity.test_result,
            status_before: before,
            status_after: after,
            blockers: activity.blockers,
        });
    }
}

pub fn default_phases() -> Vec<PhaseProgress> {
    vec![
        PhaseProgress::new(
            "phase-0",
            "Foundation",
            "Confirm product boundaries and architecture.",
        ),
        PhaseProgress::new(
            "phase-1",
            "Rust Core Skeleton",
            "Build the offline core and mock E2E path.",
        ),
        PhaseProgress::new(
            "phase-2",
            "Safety & Isolation",
            "Enforce policy, isolation, and independent verification.",
        ),
        PhaseProgress::new(
            "phase-3",
            "Live Backend Adapters",
            "Connect owner-approved external backends.",
        ),
        PhaseProgress::new(
            "phase-4",
            "Evidence Lab",
            "Run reproducible evidence and context experiments.",
        ),
        PhaseProgress::new("phase-5", "Extensibility", "Add approval-gated extensions."),
        PhaseProgress::new(
            "phase-6",
            "Domain Verticals",
            "Add separately approved domain packages.",
        ),
        PhaseProgress::new(
            "phase-7",
            "Verification & Release",
            "Audit, package, and obtain release approval.",
        ),
    ]
}

fn phase_completion(phase: &PhaseProgress) -> u8 {
    if phase.requirements.is_empty() {
        return if phase.status.is_done() { 100 } else { 0 };
    }
    let done = phase
        .requirements
        .iter()
        .filter(|requirement| requirement.status.is_done())
        .count();
    ((done * 100) / phase.requirements.len()) as u8
}

fn overall_completion(phases: &[PhaseProgress]) -> u8 {
    if phases.is_empty() {
        return 0;
    }
    let total: u32 = phases.iter().map(|phase| phase.completion as u32).sum();
    let count = phases.len() as u32;
    ((total + count / 2) / count) as u8
}

fn overall_status(phases: &[PhaseProgress]) -> DevelopmentStatus {
    if phases.is_empty() {
        return DevelopmentStatus::NotStarted;
    }
    if phases
        .iter()
        .any(|phase| phase.status == DevelopmentStatus::Failed)
    {
        return DevelopmentStatus::Failed;
    }
    if phases
        .iter()
        .any(|phase| phase.status == DevelopmentStatus::Blocked)
    {
        return DevelopmentStatus::Blocked;
    }
    if phases.iter().all(|phase| phase.status.is_done()) {
        return DevelopmentStatus::Completed;
    }
    if phases.iter().any(|phase| {
        matches!(
            phase.status,
            DevelopmentStatus::InProgress | DevelopmentStatus::Testing
        )
    }) || phases.iter().any(|phase| phase.status.is_done())
    {
        return DevelopmentStatus::InProgress;
    }
    if phases
        .iter()
        .all(|phase| phase.status == DevelopmentStatus::OnHold)
    {
        return DevelopmentStatus::OnHold;
    }
    DevelopmentStatus::NotStarted
}

fn current_implementation(
    phases: &[PhaseProgress],
    current_phase: &str,
    issues: &[IssueRecord],
) -> CurrentImplementation {
    let phase = phases
        .iter()
        .find(|phase| phase.id == current_phase)
        .or_else(|| phases.first());
    let active = phase.and_then(|phase| {
        phase
            .requirements
            .iter()
            .find(|requirement| !requirement.status.is_done())
    });
    let active_id = active.map(|requirement| requirement.id.clone());
    let last_completed = phases
        .iter()
        .flat_map(|phase| phase.requirements.iter())
        .rfind(|requirement| requirement.status == DevelopmentStatus::Completed)
        .map(|requirement| requirement.id.clone());
    let next = phases
        .iter()
        .flat_map(|phase| phase.requirements.iter())
        .find(|requirement| {
            !requirement.status.is_done() && Some(&requirement.id) != active_id.as_ref()
        })
        .map(|requirement| requirement.id.clone());
    let blockers = issues
        .iter()
        .filter(|issue| {
            matches!(
                issue.status.to_ascii_lowercase().as_str(),
                "open" | "blocked" | "in_progress"
            )
        })
        .map(|issue| issue.id.clone())
        .collect();
    CurrentImplementation {
        active_phase: phase.map(|phase| phase.id.clone()).unwrap_or_default(),
        active_requirement: active_id,
        current_task: active
            .map(|requirement| requirement.scope.clone())
            .unwrap_or_else(|| "Awaiting implementation".to_string()),
        last_completed_requirement: last_completed,
        next_requirement: next,
        current_blockers: blockers,
    }
}

fn pending_work(phases: &[PhaseProgress]) -> Vec<String> {
    let mut pending = Vec::new();
    for phase in phases {
        for requirement in &phase.requirements {
            if !requirement.status.is_done() {
                pending.push(format!(
                    "{}: {} — {}",
                    phase.id, requirement.id, requirement.scope
                ));
            }
        }
        if phase.requirements.is_empty() && !phase.status.is_done() {
            pending.push(format!("{}: {}", phase.id, phase.name));
        }
    }
    pending
}

fn phase_reports(phases: &[PhaseProgress]) -> Vec<PhaseCompletionReport> {
    phases
        .iter()
        .enumerate()
        .map(|(index, phase)| {
            let total = phase.requirements.len();
            let completed = phase
                .requirements
                .iter()
                .filter(|requirement| requirement.status.is_done())
                .count();
            let failed = phase
                .requirements
                .iter()
                .filter(|requirement| requirement.status == DevelopmentStatus::Failed)
                .count();
            let blocked = phase
                .requirements
                .iter()
                .filter(|requirement| requirement.status == DevelopmentStatus::Blocked)
                .count();
            PhaseCompletionReport {
                phase: phase.id.clone(),
                requirements_total: total,
                completed,
                pending: total.saturating_sub(completed + failed + blocked),
                failed,
                blocked,
                completion: phase.completion,
                phase_verification: phase.verification,
                phase_approval: phase.approval,
                next_phase: phases.get(index + 1).map(|next| next.id.clone()),
            }
        })
        .collect()
}

fn next_action(
    current: &CurrentImplementation,
    phases: &[PhaseProgress],
    current_phase: &str,
) -> NextAction {
    if let Some(requirement_id) = &current.active_requirement {
        let requirement = phases
            .iter()
            .flat_map(|phase| phase.requirements.iter())
            .find(|requirement| &requirement.id == requirement_id);
        return NextAction {
            immediate_next_step: format!("Complete {requirement_id}"),
            expected_outcome: requirement
                .map(|requirement| requirement.scope.clone())
                .unwrap_or_else(|| "Meet the requirement acceptance criteria.".to_string()),
            agent_instructions: default_agent_instructions().to_string(),
        };
    }
    if let Some(phase) = phases
        .iter()
        .find(|phase| phase.id == current_phase)
        .filter(|phase| !phase.status.is_done())
    {
        return NextAction {
            immediate_next_step: format!("Advance {}: {}", phase.id, phase.name),
            expected_outcome: phase.objective.clone(),
            agent_instructions: default_agent_instructions().to_string(),
        };
    }
    NextAction {
        immediate_next_step: "Review phase completion and obtain owner approval.".to_string(),
        expected_outcome: "A verified phase gate before the next phase starts.".to_string(),
        agent_instructions: default_agent_instructions().to_string(),
    }
}

fn default_agent_instructions() -> &'static str {
    "Do not proceed to the next phase until all mandatory requirements are implemented, tested, and verified."
}

fn create_parent(path: &Path) -> Result<(), String> {
    if let Some(parent) = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        fs::create_dir_all(parent)
            .map_err(|error| format!("cannot create progress directory: {error}"))?;
    }
    Ok(())
}

fn join_or(values: &[String], fallback: &str) -> String {
    if values.is_empty() {
        fallback.to_string()
    } else {
        values.join(", ")
    }
}

fn markdown_text(value: &str) -> String {
    value.replace('|', "\\|").replace(['\r', '\n'], " ")
}

fn line(output: &mut String, value: impl AsRef<str>) {
    output.push_str(value.as_ref());
    output.push('\n');
}

#[cfg(test)]
mod tests {
    use super::*;

    fn document() -> ProgressDocument {
        let mut phase = PhaseProgress::new("phase-1", "Foundation", "Build the core.");
        phase.requirements.push(RequirementProgress::new(
            "REQ-001",
            "Establish the project structure.",
        ));
        ProgressDocument::new("whiplash", vec![phase], "test-agent", "2026-01-01 00:00")
    }

    #[test]
    fn progress_contracts_are_versioned_and_derived() {
        let document = document();
        assert_eq!(document.schema_version, PROGRESS_SCHEMA_VERSION);
        assert_eq!(document.overall_completion, 0);
        assert_eq!(document.phase_reports.len(), 1);
        assert_eq!(
            document
                .current_implementation
                .active_requirement
                .as_deref(),
            Some("REQ-001")
        );
        assert!(document.validate().is_ok());
    }

    #[test]
    fn completion_requires_verification_and_appends_activity() {
        let mut document = document();
        let activity = ActivityInput {
            action: "Implemented".to_string(),
            files_modified: vec!["src/lib.rs".to_string()],
            changes_made: "Added the core module.".to_string(),
            tests_performed: "cargo test --offline".to_string(),
            test_result: TestResult::Pass,
            blockers: Vec::new(),
        };
        assert!(
            document
                .update_requirement(
                    "phase-1",
                    "REQ-001",
                    DevelopmentStatus::Completed,
                    None,
                    activity.clone(),
                    "2026-01-02 00:00",
                )
                .is_err()
        );
        document
            .update_requirement(
                "phase-1",
                "REQ-001",
                DevelopmentStatus::Completed,
                Some(VerificationStatus::Passed),
                activity,
                "2026-01-02 00:00",
            )
            .unwrap();
        assert_eq!(document.activity_log.len(), 1);
        assert_eq!(
            document.activity_log[0].status_before,
            DevelopmentStatus::NotStarted
        );
        assert_eq!(
            document.activity_log[0].status_after,
            DevelopmentStatus::Completed
        );
        assert_eq!(document.overall_completion, 100);
    }

    #[test]
    fn markdown_contains_tracking_sections() {
        let markdown = document().render_markdown().unwrap();
        for section in [
            "## 1. Project Overview",
            "## 5. Implementation Activity Log",
            "## 9. Phase Completion Report",
            "## 10. Next Action",
        ] {
            assert!(markdown.contains(section));
        }
    }
}
