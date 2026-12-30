//! Phase 6 — domain task contracts + end-to-end fixture verification.

use std::fs;
use std::path::PathBuf;
use whiplash::backend::mock::MockBackend;
use whiplash::domain::{AnalyticsContract, DomainContract};
use whiplash::evidence::RunStatus;
use whiplash::runner;
use whiplash::task::{SCHEMA_VERSION, TaskSpec};

fn temp_dir(label: &str) -> PathBuf {
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "whiplash-domain-{label}-{}-{nonce}",
        std::process::id()
    ));
    fs::create_dir_all(&path).unwrap();
    path
}

#[test]
fn analytics_contract_round_trips_with_tagged_kind() {
    let contract = DomainContract::Analytics(AnalyticsContract {
        schema_version: SCHEMA_VERSION,
        dataset: "data.csv".to_string(),
        metric: "conversion_rate".to_string(),
        null_hypothesis: "no lift".to_string(),
        alternative_hypothesis: "positive lift".to_string(),
        alpha: 0.05,
    });
    assert!(contract.validate().is_ok());

    let value = serde_json::to_value(&contract).unwrap();
    assert_eq!(value["kind"], "analytics");

    let round_tripped: DomainContract = serde_json::from_value(value).unwrap();
    assert!(round_tripped.validate().is_ok());
}

#[test]
fn analytics_fixture_passes_end_to_end_offline() {
    let task = TaskSpec::new(
        "analytics-lift".to_string(),
        "fix stats.py".to_string(),
        PathBuf::from("fixtures/analytics"),
        "python -m unittest discover -s .".to_string(),
        "python -m unittest discover -s .".to_string(),
    );
    let dir = temp_dir("analytics");
    let run_dir = dir.join("run");
    let mut backend = MockBackend::analytics_fix();
    let manifest = runner::run_task_with_backend(&task, &run_dir, &mut backend).unwrap();
    assert_eq!(manifest.status, RunStatus::Verified);
    assert!(manifest.first_try_passed);
    assert_eq!(manifest.provenance, whiplash::backend::Provenance::Mock);
    let _ = fs::remove_dir_all(&dir);
}
