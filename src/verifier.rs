use crate::cancellation::CancellationToken;
use crate::error::{EXIT_CANCELLED, EXIT_POLICY_DENIED, EXIT_TIMED_OUT};
use crate::evidence::CheckRecord;
use crate::policy;
use crate::task::{PolicyConfig, SCHEMA_VERSION};
use std::io::Read;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub fn run_checks(workspace: &Path, accept: &str, regression: &str) -> (CheckRecord, CheckRecord) {
    let config = PolicyConfig::default();
    let cancellation = CancellationToken::new();
    run_checks_with_control(workspace, accept, regression, &config, &cancellation)
}

pub fn run_checks_with_control(
    workspace: &Path,
    accept: &str,
    regression: &str,
    config: &PolicyConfig,
    cancellation: &CancellationToken,
) -> (CheckRecord, CheckRecord) {
    (
        run_check_with_control(workspace, "acceptance", accept, config, cancellation),
        run_check_with_control(workspace, "regression", regression, config, cancellation),
    )
}

/// Run acceptance and regression checks concurrently on the host's CPU threads.
pub fn run_checks_parallel(
    workspace: &Path,
    accept: &str,
    regression: &str,
    config: &PolicyConfig,
    cancellation: &CancellationToken,
) -> (CheckRecord, CheckRecord) {
    std::thread::scope(|scope| {
        let acceptance = scope.spawn(|| {
            run_check_with_control(workspace, "acceptance", accept, config, cancellation)
        });
        let regression = scope.spawn(|| {
            run_check_with_control(workspace, "regression", regression, config, cancellation)
        });
        (
            acceptance.join().expect("acceptance check thread panicked"),
            regression.join().expect("regression check thread panicked"),
        )
    })
}

pub fn run_check(workspace: &Path, name: &str, command: &str) -> CheckRecord {
    let config = PolicyConfig::default();
    let cancellation = CancellationToken::new();
    run_check_with_control(workspace, name, command, &config, &cancellation)
}

pub fn run_check_with_control(
    workspace: &Path,
    name: &str,
    command: &str,
    config: &PolicyConfig,
    cancellation: &CancellationToken,
) -> CheckRecord {
    if let Err(message) = policy::validate_command(command, config) {
        return record(
            name,
            command,
            EXIT_POLICY_DENIED,
            false,
            String::new(),
            message,
        );
    }
    if cancellation.is_cancelled() {
        return record(
            name,
            command,
            EXIT_CANCELLED,
            false,
            String::new(),
            "execution cancelled".to_string(),
        );
    }

    let mut process = shell_command(command);
    process
        .current_dir(workspace)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = match process.spawn() {
        Ok(child) => child,
        Err(error) => {
            return record(name, command, -1, false, String::new(), error.to_string());
        }
    };
    let stdout = child.stdout.take().map(read_pipe);
    let stderr = child.stderr.take().map(read_pipe);
    let started = Instant::now();
    let timeout = Duration::from_millis(config.command_timeout_ms);

    loop {
        if cancellation.is_cancelled() {
            let _ = child.kill();
            let (stdout, stderr) = wait_and_read(child, stdout, stderr);
            return record(name, command, EXIT_CANCELLED, false, stdout, stderr);
        }
        if started.elapsed() >= timeout {
            let _ = child.kill();
            let (stdout, stderr) = wait_and_read(child, stdout, stderr);
            return record(
                name,
                command,
                EXIT_TIMED_OUT,
                false,
                stdout,
                format!("{stderr}\nverifier: command timed out"),
            );
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                let exit_code = status.code().unwrap_or(-1);
                let passed = status.success();
                let (stdout, stderr) = wait_and_read(child, stdout, stderr);
                return record(name, command, exit_code, passed, stdout, stderr);
            }
            Ok(None) => thread::sleep(Duration::from_millis(10)),
            Err(error) => {
                let _ = child.kill();
                let (stdout, stderr) = wait_and_read(child, stdout, stderr);
                return record(
                    name,
                    command,
                    -1,
                    false,
                    stdout,
                    format!("{stderr}\n{error}"),
                );
            }
        }
    }
}

fn record(
    name: &str,
    command: &str,
    exit_code: i32,
    passed: bool,
    stdout: String,
    mut stderr: String,
) -> CheckRecord {
    let no_tests = stdout.contains("Ran 0 tests") || stderr.contains("Ran 0 tests");
    if no_tests {
        stderr.push_str("\nverifier: no tests were discovered");
    }
    CheckRecord {
        schema_version: SCHEMA_VERSION,
        name: name.to_string(),
        command: command.to_string(),
        exit_code,
        passed: passed && !no_tests,
        stdout,
        stderr,
    }
}

pub(crate) const MAX_PIPE_BYTES: usize = 1024 * 1024;
const TRUNCATED_OUTPUT: &[u8] = b"\n[output truncated]\n";

pub(crate) fn read_pipe<R>(mut reader: R) -> JoinHandle<Vec<u8>>
where
    R: Read + Send + 'static,
{
    thread::spawn(move || {
        let mut buffer = Vec::new();
        let mut chunk = [0_u8; 8192];
        let mut total = 0_usize;
        loop {
            match reader.read(&mut chunk) {
                Ok(0) => break,
                Ok(count) => {
                    total = total.saturating_add(count);
                    let remaining = MAX_PIPE_BYTES.saturating_sub(buffer.len());
                    let take = count.min(remaining);
                    buffer.extend_from_slice(&chunk[..take]);
                }
                Err(_) => break,
            }
        }
        if total > MAX_PIPE_BYTES {
            buffer.extend_from_slice(TRUNCATED_OUTPUT);
        }
        buffer
    })
}

pub(crate) fn wait_and_read(
    mut child: Child,
    stdout: Option<JoinHandle<Vec<u8>>>,
    stderr: Option<JoinHandle<Vec<u8>>>,
) -> (String, String) {
    let _ = child.wait();
    (join_reader(stdout), join_reader(stderr))
}

fn join_reader(handle: Option<JoinHandle<Vec<u8>>>) -> String {
    handle
        .and_then(|handle| handle.join().ok())
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .unwrap_or_default()
}

fn shell_command(command: &str) -> Command {
    #[cfg(windows)]
    let mut process = {
        let mut process = Command::new("cmd");
        process.arg("/C").arg(command);
        process
    };
    #[cfg(not(windows))]
    let mut process = {
        let mut process = Command::new("sh");
        process.arg("-c").arg(command);
        process
    };
    process.env_clear();
    for (key, value) in policy::scrubbed_env() {
        process.env(key, value);
    }
    process
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn pipe_output_is_bounded_while_being_drained() {
        let handle = read_pipe(Cursor::new(vec![b'x'; MAX_PIPE_BYTES + 128]));
        let bytes = handle.join().unwrap();
        assert!(bytes.len() <= MAX_PIPE_BYTES + TRUNCATED_OUTPUT.len());
        assert!(bytes.ends_with(TRUNCATED_OUTPUT));
    }
}
