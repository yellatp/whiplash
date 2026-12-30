use std::fmt;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const STALE_LOCK_SECONDS: u64 = 300;
static NEXT_LOCK_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Debug)]
pub enum LockError {
    Conflict(String),
    Io(String),
}

impl LockError {
    pub fn message(&self) -> String {
        match self {
            Self::Conflict(message) | Self::Io(message) => message.clone(),
        }
    }

    pub fn is_conflict(&self) -> bool {
        matches!(self, Self::Conflict(_))
    }
}

impl fmt::Display for LockError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message())
    }
}

impl std::error::Error for LockError {}

pub struct WorkspaceLock {
    path: PathBuf,
    acquired: bool,
    token: String,
}

impl WorkspaceLock {
    pub fn acquire(run_dir: &Path) -> Result<Self, LockError> {
        Self::acquire_inner(run_dir, 0)
    }

    fn acquire_inner(run_dir: &Path, attempt: u32) -> Result<Self, LockError> {
        fs::create_dir_all(run_dir).map_err(|error| LockError::Io(error.to_string()))?;
        let path = run_dir.join("lock");
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                let token = format!(
                    "pid={}\nstarted={}\nnonce={}\n",
                    std::process::id(),
                    unix_time(),
                    NEXT_LOCK_ID.fetch_add(1, Ordering::Relaxed)
                );
                file.write_all(token.as_bytes())
                    .and_then(|_| file.sync_all())
                    .map_err(|error| LockError::Io(error.to_string()))?;
                Ok(Self {
                    path,
                    acquired: true,
                    token,
                })
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                let stale = match fs::read_to_string(&path) {
                    Ok(content) => is_stale(&content),
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                        if attempt < 1 {
                            return Self::acquire_inner(run_dir, attempt + 1);
                        }
                        None
                    }
                    Err(_) => None,
                };
                if stale == Some(true) && attempt < 1 {
                    fs::remove_file(&path).map_err(|error| LockError::Io(error.to_string()))?;
                    return Self::acquire_inner(run_dir, attempt + 1);
                }
                Err(LockError::Conflict(format!(
                    "workspace lock is already held or unreadable: {}",
                    path.display()
                )))
            }
            Err(error) => Err(LockError::Io(error.to_string())),
        }
    }

    pub fn release(&mut self) -> Result<(), LockError> {
        if !self.acquired {
            return Ok(());
        }
        match fs::read_to_string(&self.path) {
            Ok(content) if content != self.token => {
                // Another run replaced the lock. Never remove its ownership record.
                self.acquired = false;
                return Ok(());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                self.acquired = false;
                return Ok(());
            }
            Err(error) => return Err(LockError::Io(error.to_string())),
        }
        match fs::remove_file(&self.path) {
            Ok(()) => {
                self.acquired = false;
                Ok(())
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                self.acquired = false;
                Ok(())
            }
            Err(error) => Err(LockError::Io(error.to_string())),
        }
    }
}

impl Drop for WorkspaceLock {
    fn drop(&mut self) {
        let _ = self.release();
    }
}

fn is_stale(content: &str) -> Option<bool> {
    let started = content
        .lines()
        .find_map(|line| line.strip_prefix("started="))
        .and_then(|value| value.parse::<u64>().ok())?;
    Some(unix_time().saturating_sub(started) > STALE_LOCK_SECONDS)
}

fn unix_time() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "whiplash-lock-{label}-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn active_and_stale_locks_are_distinguished() {
        let directory = temp_dir("active");
        let mut first = WorkspaceLock::acquire(&directory).unwrap();
        assert!(WorkspaceLock::acquire(&directory).is_err());
        first.release().unwrap();
        fs::write(directory.join("lock"), "pid=999999\nstarted=1\n").unwrap();
        let mut stale = WorkspaceLock::acquire(&directory).unwrap();
        stale.release().unwrap();
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn malformed_lock_is_not_removed_automatically() {
        let directory = temp_dir("malformed");
        let path = directory.join("lock");
        fs::write(&path, "not-a-lock").unwrap();
        assert!(WorkspaceLock::acquire(&directory).is_err());
        assert!(path.exists());
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn release_does_not_remove_a_replacement_lock() {
        let directory = temp_dir("replacement");
        let path = directory.join("lock");
        let mut first = WorkspaceLock::acquire(&directory).unwrap();
        fs::remove_file(&path).unwrap();
        fs::write(&path, "pid=999999\nstarted=1\nnonce=other\n").unwrap();
        first.release().unwrap();
        assert!(path.exists());
        let _ = fs::remove_dir_all(directory);
    }
}
