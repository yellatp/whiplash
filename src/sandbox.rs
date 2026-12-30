//! Phase 5 — container sandbox execution backend.
//!
//! Runs commands inside an ephemeral Docker container (`--rm`) as a *separate*
//! execution path. The default host-direct execution in `verifier.rs` is
//! unchanged; this sandbox is opt-in.

use crate::cancellation::CancellationToken;
use crate::verifier::{read_pipe, wait_and_read};
use serde::Serialize;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Debug, Clone)]
pub struct ContainerSandbox {
    pub image: String,
}

impl ContainerSandbox {
    pub fn new(image: impl Into<String>) -> Self {
        Self {
            image: image.into(),
        }
    }

    /// Build the `docker run --rm -v <ws>:/work -w /work <image> <command>` invocation.
    /// Exposed for testability.
    pub fn build_command(&self, workspace: &Path, command: &str, args: &[String]) -> Command {
        let mut cmd = Command::new("docker");
        cmd.arg("run")
            .arg("--rm")
            .arg("-v")
            .arg(format!("{}:/work", workspace.display()))
            .arg("-w")
            .arg("/work")
            .arg(&self.image)
            .arg(command)
            .args(args);
        cmd
    }

    /// Run a command inside the container with timeout and cancellation.
    /// `--rm` guarantees the container is removed after the run (clean teardown).
    pub fn run(
        &self,
        workspace: &Path,
        command: &str,
        args: &[String],
        timeout_ms: u64,
        cancellation: &CancellationToken,
    ) -> Result<SandboxOutput, String> {
        let mut process = self.build_command(workspace, command, args);
        process.stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = process
            .spawn()
            .map_err(|error| format!("cannot start container: {error}"))?;
        let stdout = child.stdout.take().map(read_pipe);
        let stderr = child.stderr.take().map(read_pipe);
        let started = Instant::now();
        let timeout = Duration::from_millis(timeout_ms);
        loop {
            if cancellation.is_cancelled() {
                let _ = child.kill();
                let (_, stderr) = wait_and_read(child, stdout, stderr);
                return Err(format!("container run cancelled: {stderr}"));
            }
            if started.elapsed() >= timeout {
                let _ = child.kill();
                let (_, stderr) = wait_and_read(child, stdout, stderr);
                return Err(format!("container run timed out: {stderr}"));
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    let exit_code = status.code().unwrap_or(-1);
                    let (stdout, stderr) = wait_and_read(child, stdout, stderr);
                    return Ok(SandboxOutput {
                        exit_code,
                        stdout,
                        stderr,
                    });
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(10)),
                Err(error) => {
                    let _ = child.kill();
                    let _ = wait_and_read(child, stdout, stderr);
                    return Err(format!("cannot wait for container: {error}"));
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct SandboxOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn build_command_wraps_in_ephemeral_container() {
        let sandbox = ContainerSandbox::new("python:3.11");
        let cmd = sandbox.build_command(
            &PathBuf::from("/tmp/ws"),
            "python",
            &["-m".to_string(), "unittest".to_string()],
        );
        assert_eq!(cmd.get_program(), "docker");
        let args: Vec<String> = cmd
            .get_args()
            .map(|arg| arg.to_string_lossy().to_string())
            .collect();
        assert!(args.contains(&"run".to_string()));
        assert!(args.contains(&"--rm".to_string()));
        assert!(args.contains(&"-v".to_string()));
        assert!(args.contains(&"-w".to_string()));
        assert!(args.contains(&"python:3.11".to_string()));
        assert!(args.contains(&"python".to_string()));
        // The workspace is mounted read-write at /work.
        assert!(args.windows(2).any(|w| w == ["-v", "/tmp/ws:/work"]));
        assert!(args.windows(2).any(|w| w == ["-w", "/work"]));
    }
}
