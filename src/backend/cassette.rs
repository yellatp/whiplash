//! Redacted request/response cassettes for deterministic offline replay.
//!
//! A cassette records each backend response (with its prompt and turn) from a
//! real run, redacts secrets, and can be replayed later without re-spending
//! tokens. Cassettes are distinct from scripted mock runs: they are recorded
//! artifacts, not hand-written fixtures.

use super::{Backend, BackendCapabilities, BackendRequest, BackendResponse, Provenance};
use crate::cancellation::CancellationToken;
use crate::evidence::write_atomic;
use crate::redact::Redactor;
use crate::task::SCHEMA_VERSION;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CassetteEntry {
    pub turn: u32,
    pub prompt: String,
    pub response: BackendResponse,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Cassette {
    pub schema_version: u32,
    pub entries: Vec<CassetteEntry>,
}

impl Default for Cassette {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            entries: Vec::new(),
        }
    }
}

impl Cassette {
    pub fn record(&mut self, turn: u32, prompt: String, response: BackendResponse) {
        self.entries.push(CassetteEntry {
            turn,
            prompt,
            response,
        });
    }

    /// Redact then atomically write the cassette. Secret scanning runs again
    /// inside `write_atomic`, so any undetected secret fails closed.
    pub fn save(&self, path: &Path) -> Result<(), String> {
        let redactor = Redactor::new();
        let mut redacted = self.clone();
        for entry in &mut redacted.entries {
            entry.prompt = redactor.redact_text(&entry.prompt);
            entry.response.content = redactor.redact_text(&entry.response.content);
            for call in &mut entry.response.tool_calls {
                call.arguments = redactor.redact_json(call.arguments.clone());
            }
            for patch in &mut entry.response.patches {
                patch.content = redactor.redact_text(&patch.content);
            }
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("cannot create cassette directory: {error}"))?;
        }
        let json = serde_json::to_string_pretty(&redacted)
            .map_err(|error| format!("cannot serialize cassette: {error}"))?;
        write_atomic(path, json.as_bytes())
    }

    pub fn load(path: &Path) -> Result<Self, String> {
        let text = fs::read_to_string(path)
            .map_err(|error| format!("cannot read cassette {}: {error}", path.display()))?;
        let cassette: Cassette = serde_json::from_str(&text)
            .map_err(|error| format!("invalid cassette JSON: {error}"))?;
        if cassette.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "unsupported cassette schema_version: {} (expected {})",
                cassette.schema_version, SCHEMA_VERSION
            ));
        }
        Ok(cassette)
    }
}

/// Replays recorded responses without any network or token spend.
pub struct ReplayBackend {
    entries: Vec<BackendResponse>,
    index: usize,
}

impl ReplayBackend {
    pub fn from_cassette(cassette: Cassette) -> Self {
        Self {
            entries: cassette
                .entries
                .into_iter()
                .map(|entry| entry.response)
                .collect(),
            index: 0,
        }
    }

    pub fn load(path: &Path) -> Result<Self, String> {
        Ok(Self::from_cassette(Cassette::load(path)?))
    }
}

impl Backend for ReplayBackend {
    fn name(&self) -> &str {
        "cassette"
    }

    fn capabilities(&self) -> BackendCapabilities {
        BackendCapabilities {
            inner_tools_host_intercepted: true,
            supports_streaming: false,
        }
    }

    fn respond(&mut self, _request: BackendRequest) -> Result<BackendResponse, String> {
        if self.entries.is_empty() {
            return Err("cassette has no recorded responses".to_string());
        }
        let mut response = self
            .entries
            .get(self.index)
            .cloned()
            .or_else(|| self.entries.last().cloned())
            .ok_or_else(|| "cassette response is unavailable".to_string())?;
        self.index += 1;
        // Replaying spends no tokens, so the replayed run is never "measured".
        response.provenance = Provenance::Unmeasured;
        response.cost_usd = None;
        Ok(response)
    }
}

/// Wraps a real backend and records every response into a cassette.
pub struct RecordingBackend {
    inner: Box<dyn Backend>,
    cassette: Cassette,
}

impl RecordingBackend {
    pub fn new(inner: Box<dyn Backend>) -> Self {
        Self {
            inner,
            cassette: Cassette::default(),
        }
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        self.cassette.save(path)
    }

    pub fn cassette(&self) -> &Cassette {
        &self.cassette
    }
}

impl Backend for RecordingBackend {
    fn name(&self) -> &str {
        self.inner.name()
    }

    fn capabilities(&self) -> BackendCapabilities {
        self.inner.capabilities()
    }

    fn respond(&mut self, request: BackendRequest) -> Result<BackendResponse, String> {
        self.respond_with_control(request, &CancellationToken::new())
    }

    fn respond_with_control(
        &mut self,
        request: BackendRequest,
        cancellation: &CancellationToken,
    ) -> Result<BackendResponse, String> {
        let turn = request.turn;
        let prompt = request.prompt.clone();
        let response = self.inner.respond_with_control(request, cancellation)?;
        self.cassette.record(turn, prompt, response.clone());
        Ok(response)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backend::{Patch, TokenUsage, ToolCall};
    use serde_json::json;
    use std::path::PathBuf;

    fn response() -> BackendResponse {
        BackendResponse {
            content: "fixed".to_string(),
            tool_calls: vec![ToolCall {
                name: "write".to_string(),
                arguments: json!({"path": "app.py"}),
            }],
            patches: vec![Patch {
                path: PathBuf::from("app.py"),
                content: "return True".to_string(),
            }],
            usage: TokenUsage {
                input_tokens: 10,
                output_tokens: 5,
                cached_read_tokens: 4,
                reasoning_tokens: 2,
            },
            provenance: Provenance::Measured,
            cost_usd: Some(0.001),
        }
    }

    fn temp_path(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "whiplash-cassette-{label}-{}.json",
            std::process::id()
        ))
    }

    #[test]
    fn cassette_round_trips() {
        let path = temp_path("roundtrip");
        let mut cassette = Cassette::default();
        cassette.record(0, "fix".to_string(), response());
        cassette.save(&path).unwrap();

        let loaded = Cassette::load(&path).unwrap();
        assert_eq!(loaded.entries.len(), 1);
        assert_eq!(loaded.entries[0].turn, 0);
        assert_eq!(loaded.entries[0].response.content, "fixed");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn cassette_redacts_secrets() {
        let path = temp_path("redact");
        let mut cassette = Cassette::default();
        let mut secret_response = response();
        secret_response.content = "api_key=sk-abcdef1234567890".to_string();
        secret_response.tool_calls = vec![ToolCall {
            name: "write".to_string(),
            arguments: json!({"path": "app.py", "api_key": "sk-secret-999"}),
        }];
        cassette.record(0, "Bearer abcdef123456".to_string(), secret_response);
        cassette.save(&path).unwrap();

        let raw = std::fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("sk-abcdef1234567890"), "secret leaked: {raw}");
        assert!(!raw.contains("sk-secret-999"), "secret leaked: {raw}");
        assert!(!raw.contains("abcdef123456"), "bearer leaked: {raw}");
        assert!(raw.contains("[REDACTED]"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn replay_backend_is_unmeasured_and_spends_nothing() {
        let path = temp_path("replay");
        let mut cassette = Cassette::default();
        cassette.record(0, "fix".to_string(), response());
        cassette.save(&path).unwrap();

        let mut backend = ReplayBackend::load(&path).unwrap();
        let replayed = backend
            .respond(BackendRequest::new(
                "ignored".to_string(),
                0,
                PathBuf::from("."),
            ))
            .unwrap();
        assert_eq!(replayed.content, "fixed");
        assert_eq!(replayed.provenance, Provenance::Unmeasured);
        assert!(replayed.cost_usd.is_none());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn cassette_rejects_unknown_schema_version() {
        let path = temp_path("version");
        let cassette = Cassette {
            schema_version: SCHEMA_VERSION + 1,
            entries: vec![],
        };
        std::fs::write(&path, serde_json::to_string(&cassette).unwrap()).unwrap();
        assert!(Cassette::load(&path).is_err());
        let _ = std::fs::remove_file(&path);
    }
}
