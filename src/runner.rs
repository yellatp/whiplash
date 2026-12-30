use crate::backend::mock::MockBackend;
use crate::backend::{Backend, BackendRequest, TokenUsage};
use crate::cancellation::{self, CancellationToken};
use crate::context::{self, ContextBundle};
use crate::error::{
    EXIT_CANCELLED, EXIT_LOCK_CONFLICT, EXIT_POLICY_DENIED, EXIT_TIMED_OUT,
    EXIT_VERIFICATION_FAILED, WhiplashError,
};
use crate::evidence::{Evidence, Manifest, Provenance, RunStatus, TurnRecord};
use crate::lock::WorkspaceLock;
use crate::policy::{self, Approval, PolicyAction};
use crate::redact::bounded_text;
use crate::task::{self, SCHEMA_VERSION, TaskSpec};
use crate::{git, verifier, workspace};
use std::fs;
use std::path::Path;
use std::time::Instant;

pub fn run_task(task: &TaskSpec, run_dir: &Path) -> Result<Manifest, WhiplashError> {
    run_task_with_approval(task, run_dir, Approval::approved("mock-control"))
}

pub fn run_task_with_approval(
    task: &TaskSpec,
    run_dir: &Path,
    approval: Approval,
) -> Result<Manifest, WhiplashError> {
    let mut backend = MockBackend::login_api_fix();
    run_task_with_backend_and_approval(task, run_dir, &mut backend, approval)
}

pub fn run_task_with_backend_and_approval(
    task: &TaskSpec,
    run_dir: &Path,
    backend: &mut dyn Backend,
    approval: Approval,
) -> Result<Manifest, WhiplashError> {
    let cancellation = CancellationToken::new();
    cancellation::install_signal_handlers(&cancellation).map_err(WhiplashError::internal)?;
    run_task_with_control(task, run_dir, backend, cancellation, approval)
}

pub fn run_task_with_backend(
    task: &TaskSpec,
    run_dir: &Path,
    backend: &mut dyn Backend,
) -> Result<Manifest, WhiplashError> {
    let approval = if backend.name() == "mock" {
        Approval::approved("mock-control")
    } else {
        Approval::default()
    };
    run_task_with_control(task, run_dir, backend, CancellationToken::new(), approval)
}

pub fn run_task_with_control(
    task: &TaskSpec,
    run_dir: &Path,
    backend: &mut dyn Backend,
    cancellation: CancellationToken,
    approval: Approval,
) -> Result<Manifest, WhiplashError> {
    task.validate().map_err(WhiplashError::usage)?;
    let context_bundle = context::load(&task.context).map_err(WhiplashError::usage)?;
    if !backend.capabilities().inner_tools_host_intercepted && !approval.approved {
        return Err(WhiplashError::policy(
            "backend inner tools are not host-intercepted; explicit approval is required",
        ));
    }
    fs::create_dir_all(run_dir).map_err(|error| WhiplashError::internal(error.to_string()))?;
    let _lock = WorkspaceLock::acquire(run_dir).map_err(|error| {
        if error.is_conflict() {
            WhiplashError::lock(error.message())
        } else {
            WhiplashError::internal(error.message())
        }
    })?;
    for entry in
        fs::read_dir(run_dir).map_err(|error| WhiplashError::internal(error.to_string()))?
    {
        let entry = entry.map_err(|error| WhiplashError::internal(error.to_string()))?;
        if entry.file_name().to_string_lossy() != "lock" {
            return Err(WhiplashError::usage("run directory must be empty"));
        }
    }

    let started = Instant::now();
    let provenance = if backend.name() == "mock" {
        Provenance::Mock
    } else {
        Provenance::Unmeasured
    };
    let mut evidence =
        Evidence::create(run_dir, task, provenance).map_err(WhiplashError::internal)?;
    let git_snapshot = git::capture(&task.fixture);
    evidence
        .write_json_file("git.json", &git_snapshot)
        .map_err(WhiplashError::internal)?;
    let result = run_inner(
        task,
        run_dir,
        &mut evidence,
        backend,
        &context_bundle,
        &cancellation,
        &approval,
        started,
    );
    match result {
        Ok(manifest) => Ok(manifest),
        Err(error) => {
            evidence.manifest.latency_ms =
                started.elapsed().as_millis().min(u64::MAX as u128) as u64;
            let status = match error.code {
                EXIT_CANCELLED => RunStatus::Cancelled,
                EXIT_TIMED_OUT => RunStatus::TimedOut,
                EXIT_POLICY_DENIED => RunStatus::PolicyDenied,
                EXIT_LOCK_CONFLICT => RunStatus::LockConflict,
                EXIT_VERIFICATION_FAILED => RunStatus::Failed,
                _ => RunStatus::Error,
            };
            let _ = evidence.record_error(status, error.code, &error.message);
            Err(error)
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn run_inner(
    task: &TaskSpec,
    run_dir: &Path,
    evidence: &mut Evidence,
    backend: &mut dyn Backend,
    context_bundle: &ContextBundle,
    cancellation: &CancellationToken,
    approval: &Approval,
    started: Instant,
) -> Result<Manifest, WhiplashError> {
    if cancellation.is_cancelled() {
        return Err(WhiplashError::cancelled(
            "execution cancelled before workspace creation",
        ));
    }
    let workspace_path = workspace::isolate_with_policy(&task.fixture, run_dir, &task.policy)
        .map_err(WhiplashError::internal)?;
    let snapshot = workspace::snapshot(&workspace_path).map_err(WhiplashError::internal)?;
    evidence
        .write_plan(&task::compile(task))
        .map_err(WhiplashError::internal)?;

    let result = (|| -> Result<Manifest, WhiplashError> {
        let mut total_usage = TokenUsage::default();
        let mut all_turns_measured = backend.name() != "mock";
        let mut total_cost_usd = 0.0;
        let mut first_try_passed = false;
        let mut final_passed = false;
        let mut correction_turns = 0;
        let mut acceptance_passed = false;
        let mut regression_passed = false;
        // Stable prefix: task + selective files + skills. Kept unchanged across
        // turns so provider prompt caches can reuse it (cache-prefix discipline).
        let mut stable_prefix = task.prompt.clone();
        if task.selective {
            let selected = crate::selective::select_files(
                &workspace_path,
                &task.prompt,
                &crate::selective::Limits::default(),
            )
            .map_err(WhiplashError::internal)?;
            if !selected.is_empty() {
                let rendered = crate::selective::render_selected(&selected);
                stable_prefix.push_str("\n\n");
                stable_prefix.push_str(&policy::untrusted_block("selected files", &rendered));
            }
        }
        for skill_path in &task.skills {
            let skill = crate::skill::Skill::load(skill_path).map_err(WhiplashError::internal)?;
            stable_prefix.push_str("\n\n");
            stable_prefix.push_str(&policy::untrusted_block("skill", &skill.render()));
        }
        // Folded history: one compact line per failed turn instead of the full
        // verification output, so the prompt stays bounded across turns.
        let mut folded_history = String::new();

        for turn in 0..=task.max_followups {
            if cancellation.is_cancelled() {
                return Err(WhiplashError::cancelled("execution cancelled"));
            }
            policy::authorize(&task.policy, approval, PolicyAction::Command)
                .map_err(WhiplashError::policy)?;
            let mut prompt = stable_prefix.clone();
            if !folded_history.is_empty() {
                prompt.push_str("\n\nPrior attempts (folded):\n");
                prompt.push_str(&folded_history);
            }
            let response = backend
                .respond_with_control(
                    BackendRequest::new(prompt.clone(), turn, workspace_path.clone())
                        .with_context(context_bundle.clone()),
                    cancellation,
                )
                .map_err(WhiplashError::internal)?;
            if backend.name() != "mock" {
                match (response.provenance, response.cost_usd) {
                    (Provenance::Measured, Some(cost))
                        if cost.is_finite()
                            && cost >= 0.0
                            && response.usage.billed_tokens() > 0 =>
                    {
                        total_cost_usd += cost;
                        if !total_cost_usd.is_finite() {
                            return Err(WhiplashError::internal(
                                "backend cost total is not finite",
                            ));
                        }
                    }
                    _ => all_turns_measured = false,
                }
            }
            let response_provenance = if backend.name() == "mock" {
                Provenance::Mock
            } else if all_turns_measured {
                Provenance::Measured
            } else {
                Provenance::Unmeasured
            };
            evidence.manifest.provenance = response_provenance;
            evidence.manifest.cost_usd = if response_provenance == Provenance::Measured {
                Some(total_cost_usd)
            } else {
                None
            };
            total_usage.add(&response.usage);
            policy::authorize(&task.policy, approval, PolicyAction::Write)
                .map_err(WhiplashError::policy)?;
            for patch in &response.patches {
                workspace::apply_patch_with_policy(&workspace_path, patch, &task.policy)
                    .map_err(patch_error)?;
            }
            policy::authorize(&task.policy, approval, PolicyAction::Command)
                .map_err(WhiplashError::policy)?;
            let (acceptance, regression) = if task.policy.parallel_checks {
                verifier::run_checks_parallel(
                    &workspace_path,
                    &task.accept,
                    &task.regression,
                    &task.policy,
                    cancellation,
                )
            } else {
                verifier::run_checks_with_control(
                    &workspace_path,
                    &task.accept,
                    &task.regression,
                    &task.policy,
                    cancellation,
                )
            };
            evidence
                .write_check(&acceptance)
                .map_err(WhiplashError::internal)?;
            evidence
                .write_check(&regression)
                .map_err(WhiplashError::internal)?;
            check_control_error(&acceptance)?;
            check_control_error(&regression)?;
            acceptance_passed = acceptance.passed;
            regression_passed = regression.passed;
            let passed = acceptance_passed && regression_passed;
            if turn == 0 {
                first_try_passed = passed;
            }
            let run_id = evidence.manifest.run_id.clone();
            let patch_paths = response
                .patches
                .iter()
                .map(|patch| patch.path.clone())
                .collect();
            evidence
                .append_turn(&TurnRecord {
                    schema_version: SCHEMA_VERSION,
                    run_id,
                    turn,
                    prompt: prompt.clone(),
                    response: response.content,
                    tool_calls: response.tool_calls,
                    patches: patch_paths,
                    usage: response.usage,
                    acceptance_passed,
                    regression_passed,
                })
                .map_err(WhiplashError::internal)?;
            if passed {
                final_passed = true;
                correction_turns = turn;
                evidence
                    .finish(
                        RunStatus::Verified,
                        first_try_passed,
                        final_passed,
                        correction_turns,
                        acceptance_passed,
                        regression_passed,
                        total_usage,
                        started.elapsed().as_millis().min(u64::MAX as u128) as u64,
                    )
                    .map_err(WhiplashError::internal)?;
                return Ok(evidence.manifest.clone());
            }
            if turn < task.max_followups {
                folded_history.push_str(&fold_turn(turn, &acceptance, &regression));
                folded_history.push('\n');
            }
        }

        if !final_passed {
            correction_turns = task.max_followups;
        }
        evidence
            .finish_with_outcome(
                RunStatus::Failed,
                first_try_passed,
                final_passed,
                correction_turns,
                acceptance_passed,
                regression_passed,
                total_usage,
                started.elapsed().as_millis().min(u64::MAX as u128) as u64,
                EXIT_VERIFICATION_FAILED,
                Some("verification failed".to_string()),
            )
            .map_err(WhiplashError::internal)?;
        Err(WhiplashError::verification("verification failed"))
    })();

    let should_restore = match &result {
        Ok(manifest) => manifest.status != RunStatus::Verified,
        Err(_) => true,
    };
    if should_restore {
        let _ = workspace::restore_snapshot(&workspace_path, &snapshot);
    }
    result
}

pub fn check_control_error(check: &crate::evidence::CheckRecord) -> Result<(), WhiplashError> {
    match check.exit_code {
        EXIT_POLICY_DENIED => Err(WhiplashError::policy(check.stderr.clone())),
        EXIT_TIMED_OUT => Err(WhiplashError::timeout(check.stderr.clone())),
        EXIT_CANCELLED => Err(WhiplashError::cancelled(check.stderr.clone())),
        _ => Ok(()),
    }
}

fn fold_turn(
    turn: u32,
    acceptance: &crate::evidence::CheckRecord,
    regression: &crate::evidence::CheckRecord,
) -> String {
    let mut parts = Vec::new();
    if !acceptance.passed {
        parts.push(format!(
            "acceptance FAIL ({})",
            last_error_line(&acceptance.stderr)
        ));
    }
    if !regression.passed {
        parts.push(format!(
            "regression FAIL ({})",
            last_error_line(&regression.stderr)
        ));
    }
    if parts.is_empty() {
        format!("Turn {turn}: passed")
    } else {
        format!("Turn {turn}: {}", parts.join("; "))
    }
}

fn last_error_line(stderr: &str) -> String {
    let line = stderr
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("")
        .trim();
    bounded_text(line, 160)
}

fn patch_error(message: String) -> WhiplashError {
    if message.contains("scope")
        || message.contains("relative")
        || message.contains("escapes")
        || message.contains("outside")
        || message.contains("symlink")
    {
        WhiplashError::policy(message)
    } else {
        WhiplashError::internal(message)
    }
}
