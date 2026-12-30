//! Phase 6 — domain task contracts (analytics, ML evaluation, FastAPI inference).
//!
//! These are *contracts only*: typed, `schema_version`-aware descriptions of
//! domain tasks. The actual Python/FastAPI/AstroJS implementations live in
//! separate packages/services and are never pulled into the Rust crate.

use crate::task::SCHEMA_VERSION;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnalyticsContract {
    pub schema_version: u32,
    pub dataset: String,
    pub metric: String,
    pub null_hypothesis: String,
    pub alternative_hypothesis: String,
    /// Significance level, in (0, 1).
    pub alpha: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MlEvalContract {
    pub schema_version: u32,
    pub model: String,
    pub test_set: String,
    pub metrics: Vec<String>,
    /// Pass/fail threshold in [0, 1].
    pub threshold: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FastApiContract {
    pub schema_version: u32,
    pub endpoint: String,
    pub latency_budget_ms: u64,
    pub input_schema: serde_json::Value,
    pub output_schema: serde_json::Value,
}

impl AnalyticsContract {
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "unsupported analytics contract schema_version: {}",
                self.schema_version
            ));
        }
        if self.dataset.trim().is_empty() {
            return Err("analytics contract dataset is required".to_string());
        }
        if self.metric.trim().is_empty() {
            return Err("analytics contract metric is required".to_string());
        }
        if self.null_hypothesis.trim().is_empty() || self.alternative_hypothesis.trim().is_empty() {
            return Err("analytics contract hypotheses are required".to_string());
        }
        if !(self.alpha > 0.0 && self.alpha < 1.0) {
            return Err("analytics contract alpha must be in (0, 1)".to_string());
        }
        Ok(())
    }
}

impl MlEvalContract {
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "unsupported ML eval contract schema_version: {}",
                self.schema_version
            ));
        }
        if self.model.trim().is_empty() || self.test_set.trim().is_empty() {
            return Err("ML eval contract model and test_set are required".to_string());
        }
        if self.metrics.is_empty() {
            return Err("ML eval contract metrics are required".to_string());
        }
        if !(0.0..=1.0).contains(&self.threshold) {
            return Err("ML eval contract threshold must be in [0, 1]".to_string());
        }
        Ok(())
    }
}

impl FastApiContract {
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != SCHEMA_VERSION {
            return Err(format!(
                "unsupported FastAPI contract schema_version: {}",
                self.schema_version
            ));
        }
        if self.endpoint.trim().is_empty() {
            return Err("FastAPI contract endpoint is required".to_string());
        }
        if self.latency_budget_ms == 0 {
            return Err("FastAPI contract latency budget must be greater than zero".to_string());
        }
        Ok(())
    }
}

/// A tagged domain contract. The `kind` discriminator lets the harness route a
/// domain task to the right verifier without pulling the domain's runtime.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DomainContract {
    Analytics(AnalyticsContract),
    MlEval(MlEvalContract),
    FastApi(FastApiContract),
}

impl DomainContract {
    pub fn validate(&self) -> Result<(), String> {
        match self {
            DomainContract::Analytics(contract) => contract.validate(),
            DomainContract::MlEval(contract) => contract.validate(),
            DomainContract::FastApi(contract) => contract.validate(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn analytics() -> AnalyticsContract {
        AnalyticsContract {
            schema_version: SCHEMA_VERSION,
            dataset: "data.csv".to_string(),
            metric: "conversion_rate".to_string(),
            null_hypothesis: "no lift".to_string(),
            alternative_hypothesis: "positive lift".to_string(),
            alpha: 0.05,
        }
    }

    #[test]
    fn analytics_contract_validates() {
        assert!(analytics().validate().is_ok());

        let mut bad = analytics();
        bad.alpha = 0.0;
        assert!(bad.validate().is_err());

        let mut bad = analytics();
        bad.schema_version = SCHEMA_VERSION + 1;
        assert!(bad.validate().is_err());
    }

    #[test]
    fn ml_eval_contract_validates() {
        let contract = MlEvalContract {
            schema_version: SCHEMA_VERSION,
            model: "model.bin".to_string(),
            test_set: "test.csv".to_string(),
            metrics: vec!["accuracy".to_string()],
            threshold: 0.9,
        };
        assert!(contract.validate().is_ok());

        let mut bad = contract.clone();
        bad.threshold = 1.5;
        assert!(bad.validate().is_err());

        let mut bad = contract;
        bad.metrics.clear();
        assert!(bad.validate().is_err());
    }

    #[test]
    fn fastapi_contract_validates() {
        let contract = FastApiContract {
            schema_version: SCHEMA_VERSION,
            endpoint: "/predict".to_string(),
            latency_budget_ms: 100,
            input_schema: serde_json::json!({"type": "object"}),
            output_schema: serde_json::json!({"type": "object"}),
        };
        assert!(contract.validate().is_ok());

        let mut bad = contract;
        bad.latency_budget_ms = 0;
        assert!(bad.validate().is_err());
    }

    #[test]
    fn tagged_enum_discriminates_kind() {
        let value = serde_json::to_value(DomainContract::Analytics(analytics())).unwrap();
        assert_eq!(value["kind"], "analytics");

        let round_tripped: DomainContract = serde_json::from_value(value).unwrap();
        assert!(matches!(round_tripped, DomainContract::Analytics(_)));
        assert!(round_tripped.validate().is_ok());
    }
}
