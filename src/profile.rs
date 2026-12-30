//! Local runtime profile: a single-user, SQLite-backed key/value store for the
//! harness's own runtime identity and BYOK orchestration details (user details,
//! gateway configuration, and provider API keys).
//!
//! This is a *local* observability/configuration feature. It holds no remote
//! side effects, never prints secret values by default, and is separate from
//! run evidence (`evidence.rs`) and progress tracking (`progress.rs`).

use rusqlite::Connection;
use std::path::Path;

/// Keys whose values are treated as secrets and redacted in listings.
fn is_secret_key(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    [
        "api_key",
        "secret",
        "token",
        "password",
        "credential",
        "authorization",
    ]
    .iter()
    .any(|marker| {
        lower == *marker
            || lower.ends_with(&format!(".{marker}"))
            || lower.ends_with(&format!("_{marker}"))
    })
}

pub struct RuntimeProfile {
    conn: Connection,
}

impl RuntimeProfile {
    /// Open (or create) the profile database and ensure the schema exists.
    pub fn open(path: &Path) -> Result<Self, String> {
        let conn =
            Connection::open(path).map_err(|error| format!("cannot open profile: {error}"))?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS profile (
                key        TEXT PRIMARY KEY,
                value      TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        )
        .map_err(|error| format!("cannot initialize profile: {error}"))?;
        Ok(Self { conn })
    }

    /// Upsert a key/value pair.
    pub fn set(&self, key: &str, value: &str) -> Result<(), String> {
        if key.trim().is_empty() {
            return Err("profile key must not be empty".to_string());
        }
        self.conn
            .execute(
                "INSERT INTO profile (key, value, updated_at) VALUES (?1, ?2, datetime('now'))
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                rusqlite::params![key, value],
            )
            .map_err(|error| format!("cannot set profile key {key}: {error}"))?;
        Ok(())
    }

    /// Read the raw value for a key, if present.
    pub fn get(&self, key: &str) -> Result<Option<String>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT value FROM profile WHERE key = ?1")
            .map_err(|error| format!("cannot read profile key {key}: {error}"))?;
        let mut rows = statement
            .query(rusqlite::params![key])
            .map_err(|error| format!("cannot read profile key {key}: {error}"))?;
        let Some(row) = rows.next().map_err(|error| error.to_string())? else {
            return Ok(None);
        };
        let value: String = row.get(0).map_err(|error| error.to_string())?;
        Ok(Some(value))
    }

    /// Remove a key if present.
    pub fn remove(&self, key: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM profile WHERE key = ?1", rusqlite::params![key])
            .map_err(|error| format!("cannot remove profile key {key}: {error}"))?;
        Ok(())
    }

    /// All (key, value) pairs, ordered by key. Values are returned raw.
    pub fn entries(&self) -> Result<Vec<(String, String)>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT key, value FROM profile ORDER BY key")
            .map_err(|error| format!("cannot list profile: {error}"))?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|error| format!("cannot list profile: {error}"))?;
        let mut entries = Vec::new();
        for row in rows {
            entries.push(row.map_err(|error| error.to_string())?);
        }
        Ok(entries)
    }

    /// All (key, value) pairs with secret values replaced by `[redacted]`.
    pub fn entries_redacted(&self) -> Result<Vec<(String, String)>, String> {
        Ok(self
            .entries()?
            .into_iter()
            .map(|(key, value)| {
                if is_secret_key(&key) {
                    (key, "[redacted]".to_string())
                } else {
                    (key, value)
                }
            })
            .collect())
    }

    /// BYOK provider entries as `(provider_name, api_key)`, ordered by name.
    /// Provider keys are stored as `provider.<name>.api_key`.
    pub fn provider_keys(&self) -> Result<Vec<(String, String)>, String> {
        let mut providers = Vec::new();
        for (key, value) in self.entries()? {
            if let Some(rest) = key.strip_prefix("provider.")
                && let Some(name) = rest.strip_suffix(".api_key")
            {
                providers.push((name.to_string(), value));
            }
        }
        providers.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(providers)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_profile(name: &str) -> (PathBuf, RuntimeProfile) {
        let path = std::env::temp_dir().join(format!(
            "whiplash-profile-test-{name}-{}.sqlite",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let profile = RuntimeProfile::open(&path).unwrap();
        (path, profile)
    }

    #[test]
    fn set_get_round_trips() {
        let (path, profile) = temp_profile("roundtrip");
        profile.set("user.name", "Ada").unwrap();
        assert_eq!(profile.get("user.name").unwrap().as_deref(), Some("Ada"));
        assert_eq!(profile.get("missing").unwrap(), None);
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn set_overwrites_existing_key() {
        let (path, profile) = temp_profile("overwrite");
        profile.set("gateway.model", "auto").unwrap();
        profile.set("gateway.model", "deepseek-chat").unwrap();
        assert_eq!(
            profile.get("gateway.model").unwrap().as_deref(),
            Some("deepseek-chat")
        );
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn redacted_entries_hide_secret_values() {
        let (path, profile) = temp_profile("redact");
        profile.set("user.name", "Ada").unwrap();
        profile
            .set("gateway.api_key", "mnfst_super_secret")
            .unwrap();
        profile
            .set("provider.deepseek.api_key", "sk-deepseek-123")
            .unwrap();
        profile.set("gateway.model", "auto").unwrap();

        let entries = profile.entries_redacted().unwrap();
        let map: std::collections::HashMap<_, _> = entries.into_iter().collect();
        assert_eq!(map.get("user.name").map(String::as_str), Some("Ada"));
        assert_eq!(map.get("gateway.model").map(String::as_str), Some("auto"));
        assert_eq!(
            map.get("gateway.api_key").map(String::as_str),
            Some("[redacted]")
        );
        assert_eq!(
            map.get("provider.deepseek.api_key").map(String::as_str),
            Some("[redacted]")
        );

        // Raw entries still expose values for orchestration.
        let raw = profile.entries().unwrap();
        let raw_map: std::collections::HashMap<_, _> = raw.into_iter().collect();
        assert_eq!(
            raw_map.get("provider.deepseek.api_key").map(String::as_str),
            Some("sk-deepseek-123")
        );
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn remove_deletes_key() {
        let (path, profile) = temp_profile("remove");
        profile.set("user.name", "Ada").unwrap();
        profile.remove("user.name").unwrap();
        assert_eq!(profile.get("user.name").unwrap(), None);
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn open_is_idempotent() {
        let (path, _) = temp_profile("idempotent");
        let profile = RuntimeProfile::open(&path).unwrap();
        profile.set("a", "b").unwrap();
        drop(profile);
        let reopened = RuntimeProfile::open(&path).unwrap();
        assert_eq!(reopened.get("a").unwrap().as_deref(), Some("b"));
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn secret_key_detection() {
        assert!(is_secret_key("api_key"));
        assert!(is_secret_key("gateway.api_key"));
        assert!(is_secret_key("gateway.admin_api_key"));
        assert!(is_secret_key("provider.deepseek.api_key"));
        assert!(is_secret_key("x.password"));
        assert!(is_secret_key("token"));
        assert!(!is_secret_key("gateway.model"));
        assert!(!is_secret_key("user.name"));
        assert!(!is_secret_key("monkey"));
    }
}
