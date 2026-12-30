//! Phase 5 — optional SQLite index over run history.
//!
//! A read/query layer over run manifests and turn counts. It never replaces
//! the atomic raw JSONL evidence (`manifest.json` / `turns.jsonl`); those remain
//! the source of truth. The index is rebuilt from them.

use crate::evidence::{Manifest, read_manifest, read_turns};
use rusqlite::Connection;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct RunSummary {
    pub run_id: String,
    pub task_id: String,
    pub status: String,
    pub provenance: String,
    pub cost_usd: Option<f64>,
    pub input_tokens: u32,
    pub output_tokens: u32,
    pub first_try_passed: bool,
    pub latency_ms: u64,
    pub turns: usize,
}

pub struct RunIndex {
    conn: Connection,
}

impl RunIndex {
    pub fn open(path: &Path) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|error| format!("cannot open index: {error}"))?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS runs (
                run_id             TEXT PRIMARY KEY,
                task_id            TEXT NOT NULL,
                status             TEXT NOT NULL,
                provenance         TEXT NOT NULL,
                cost_usd           REAL,
                input_tokens       INTEGER NOT NULL DEFAULT 0,
                output_tokens      INTEGER NOT NULL DEFAULT 0,
                cached_read_tokens INTEGER NOT NULL DEFAULT 0,
                reasoning_tokens   INTEGER NOT NULL DEFAULT 0,
                first_try_passed   INTEGER NOT NULL DEFAULT 0,
                latency_ms         INTEGER NOT NULL DEFAULT 0,
                turns              INTEGER NOT NULL DEFAULT 0,
                indexed_at         TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        )
        .map_err(|error| format!("cannot initialize index: {error}"))?;
        Ok(Self { conn })
    }

    /// Index a run directory by reading its raw evidence.
    pub fn index_run(&self, run_dir: &Path) -> Result<RunSummary, String> {
        let manifest = read_manifest(run_dir)?;
        let turns = read_turns(run_dir).unwrap_or_default();
        let summary = summarize(&manifest, turns.len());
        self.conn
            .execute(
                "INSERT INTO runs (
                    run_id, task_id, status, provenance, cost_usd,
                    input_tokens, output_tokens, cached_read_tokens, reasoning_tokens,
                    first_try_passed, latency_ms, turns, indexed_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, datetime('now'))
                 ON CONFLICT(run_id) DO UPDATE SET
                    task_id = excluded.task_id,
                    status = excluded.status,
                    provenance = excluded.provenance,
                    cost_usd = excluded.cost_usd,
                    input_tokens = excluded.input_tokens,
                    output_tokens = excluded.output_tokens,
                    cached_read_tokens = excluded.cached_read_tokens,
                    reasoning_tokens = excluded.reasoning_tokens,
                    first_try_passed = excluded.first_try_passed,
                    latency_ms = excluded.latency_ms,
                    turns = excluded.turns,
                    indexed_at = excluded.indexed_at",
                rusqlite::params![
                    summary.run_id,
                    summary.task_id,
                    summary.status,
                    summary.provenance,
                    summary.cost_usd,
                    summary.input_tokens,
                    summary.output_tokens,
                    manifest.tokens.cached_read_tokens,
                    manifest.tokens.reasoning_tokens,
                    summary.first_try_passed,
                    summary.latency_ms,
                    summary.turns,
                ],
            )
            .map_err(|error| format!("cannot index run: {error}"))?;
        Ok(summary)
    }

    pub fn list(&self) -> Result<Vec<RunSummary>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT run_id, task_id, status, provenance, cost_usd,
                        input_tokens, output_tokens, first_try_passed, latency_ms, turns
                 FROM runs ORDER BY indexed_at DESC",
            )
            .map_err(|error| format!("cannot list index: {error}"))?;
        let rows = statement
            .query_map([], |row| {
                Ok(RunSummary {
                    run_id: row.get(0)?,
                    task_id: row.get(1)?,
                    status: row.get(2)?,
                    provenance: row.get(3)?,
                    cost_usd: row.get(4)?,
                    input_tokens: row.get(5)?,
                    output_tokens: row.get(6)?,
                    first_try_passed: row.get::<_, i64>(7)? != 0,
                    latency_ms: row.get::<_, i64>(8)? as u64,
                    turns: row.get::<_, i64>(9)? as usize,
                })
            })
            .map_err(|error| format!("cannot list index: {error}"))?;
        let mut summaries = Vec::new();
        for row in rows {
            summaries.push(row.map_err(|error| error.to_string())?);
        }
        Ok(summaries)
    }

    pub fn get(&self, run_id: &str) -> Result<Option<RunSummary>, String> {
        Ok(self
            .list()?
            .into_iter()
            .find(|summary| summary.run_id == run_id))
    }
}

fn summarize(manifest: &Manifest, turns: usize) -> RunSummary {
    RunSummary {
        run_id: manifest.run_id.clone(),
        task_id: manifest.task_id.clone(),
        status: serde_json::to_value(manifest.status)
            .ok()
            .and_then(|value| value.as_str().map(String::from))
            .unwrap_or_else(|| format!("{:?}", manifest.status)),
        provenance: serde_json::to_value(manifest.provenance)
            .ok()
            .and_then(|value| value.as_str().map(String::from))
            .unwrap_or_else(|| format!("{:?}", manifest.provenance)),
        cost_usd: manifest.cost_usd,
        input_tokens: manifest.tokens.input_tokens,
        output_tokens: manifest.tokens.output_tokens,
        first_try_passed: manifest.first_try_passed,
        latency_ms: manifest.latency_ms,
        turns,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backend::mock::MockBackend;
    use crate::runner;
    use crate::task::TaskSpec;
    use std::fs;
    use std::path::PathBuf;

    fn temp_dir(label: &str) -> PathBuf {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "whiplash-index-{label}-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn indexes_and_lists_a_run() {
        let dir = temp_dir("index");
        let task = TaskSpec::new(
            "index-task".to_string(),
            "fix login".to_string(),
            PathBuf::from("fixtures/login_api"),
            "python -m unittest discover -s .".to_string(),
            "python -m unittest discover -s .".to_string(),
        );
        let run_dir = dir.join("run");
        let mut backend = MockBackend::login_api_fix();
        runner::run_task_with_backend(&task, &run_dir, &mut backend).unwrap();

        let index_path = dir.join("index.sqlite");
        let index = RunIndex::open(&index_path).unwrap();
        let summary = index.index_run(&run_dir).unwrap();
        assert_eq!(summary.status, "verified");
        assert_eq!(summary.provenance, "mock");
        assert_eq!(summary.turns, 1);

        let listed = index.list().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].run_id, summary.run_id);
        assert!(index.get(&summary.run_id).unwrap().is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn raw_evidence_remains_source_of_truth() {
        // The index is derived; the raw manifest/turns files still exist and
        // the index does not own them.
        let dir = temp_dir("source");
        let task = TaskSpec::new(
            "source-task".to_string(),
            "fix login".to_string(),
            PathBuf::from("fixtures/login_api"),
            "python -m unittest discover -s .".to_string(),
            "python -m unittest discover -s .".to_string(),
        );
        let run_dir = dir.join("run");
        let mut backend = MockBackend::login_api_fix();
        runner::run_task_with_backend(&task, &run_dir, &mut backend).unwrap();
        assert!(run_dir.join("manifest.json").exists());
        assert!(run_dir.join("turns.jsonl").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
