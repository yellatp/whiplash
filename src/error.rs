use std::fmt;

pub const EXIT_SUCCESS: i32 = 0;
pub const EXIT_VERIFICATION_FAILED: i32 = 1;
pub const EXIT_USAGE: i32 = 2;
pub const EXIT_POLICY_DENIED: i32 = 3;
pub const EXIT_LOCK_CONFLICT: i32 = 4;
pub const EXIT_TIMED_OUT: i32 = 124;
pub const EXIT_CANCELLED: i32 = 130;
pub const EXIT_INTERNAL: i32 = 70;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WhiplashError {
    pub code: i32,
    pub message: String,
}

impl WhiplashError {
    pub fn new(code: i32, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn usage(message: impl Into<String>) -> Self {
        Self::new(EXIT_USAGE, message)
    }

    pub fn verification(message: impl Into<String>) -> Self {
        Self::new(EXIT_VERIFICATION_FAILED, message)
    }

    pub fn policy(message: impl Into<String>) -> Self {
        Self::new(EXIT_POLICY_DENIED, message)
    }

    pub fn lock(message: impl Into<String>) -> Self {
        Self::new(EXIT_LOCK_CONFLICT, message)
    }

    pub fn timeout(message: impl Into<String>) -> Self {
        Self::new(EXIT_TIMED_OUT, message)
    }

    pub fn cancelled(message: impl Into<String>) -> Self {
        Self::new(EXIT_CANCELLED, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(EXIT_INTERNAL, message)
    }
}

impl fmt::Display for WhiplashError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for WhiplashError {}

impl From<String> for WhiplashError {
    fn from(message: String) -> Self {
        Self::internal(message)
    }
}

impl From<&str> for WhiplashError {
    fn from(message: &str) -> Self {
        Self::internal(message.to_string())
    }
}
