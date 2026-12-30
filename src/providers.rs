//! Future work — BYOK multi-provider orchestration.
//!
//! Lets a user store multiple provider API keys in the runtime profile and
//! register them with the gateway so a single project can route across many
//! providers. Routing/failover stays in the gateway layer; this module only
//! manages keys and orchestrates registration.

use crate::profile::RuntimeProfile;
use serde::Serialize;
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ProviderInfo {
    pub name: String,
    pub has_key: bool,
}

pub struct ProviderManager {
    profile: RuntimeProfile,
}

impl ProviderManager {
    pub fn open(path: &Path) -> Result<Self, String> {
        Ok(Self {
            profile: RuntimeProfile::open(path)?,
        })
    }

    pub fn add(&self, name: &str, api_key: &str) -> Result<(), String> {
        if name.trim().is_empty() {
            return Err("provider name is required".to_string());
        }
        if api_key.trim().is_empty() {
            return Err("provider API key is required".to_string());
        }
        self.profile
            .set(&format!("provider.{name}.api_key"), api_key)
    }

    pub fn list(&self) -> Result<Vec<ProviderInfo>, String> {
        Ok(self
            .profile
            .provider_keys()?
            .into_iter()
            .map(|(name, _)| ProviderInfo {
                name,
                has_key: true,
            })
            .collect())
    }

    pub fn remove(&self, name: &str) -> Result<(), String> {
        self.profile.remove(&format!("provider.{name}.api_key"))
    }

    /// Register a stored provider with the gateway (live orchestration call).
    /// Uses the gateway config + admin key already stored in the profile.
    pub fn connect(&self, name: &str) -> Result<String, String> {
        let base_url = self
            .profile
            .get("gateway.base_url")?
            .unwrap_or_else(|| "http://localhost:2099".to_string());
        let admin_key = self
            .profile
            .get("gateway.admin_api_key")?
            .ok_or_else(|| "gateway.admin_api_key is not set".to_string())?;
        let agent = self
            .profile
            .get("gateway.agent_name")?
            .ok_or_else(|| "gateway.agent_name is not set".to_string())?;
        let api_key = self
            .profile
            .get(&format!("provider.{name}.api_key"))?
            .ok_or_else(|| format!("provider {name} has no stored API key"))?;

        let body = serde_json::json!({
            "provider": name,
            "apiKey": api_key,
            "authType": "api_key",
        });
        let body = serde_json::to_string(&body)
            .map_err(|error| format!("cannot serialize provider connect body: {error}"))?;
        let url = format!(
            "{}/api/v1/routing/{}/providers",
            base_url.trim_end_matches('/'),
            agent
        );
        let agent_http: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_millis(60_000)))
            .build()
            .into();
        let mut response = agent_http
            .post(&url)
            .header("Content-Type", "application/json")
            .header("X-API-Key", &admin_key)
            .send(body)
            .map_err(|error| format!("gateway provider connect failed: {error}"))?;
        let status = response.status().as_u16();
        if !(200..300).contains(&status) {
            return Err(format!("gateway provider connect returned HTTP {status}"));
        }
        response
            .body_mut()
            .read_to_string()
            .map_err(|error| format!("gateway provider connect read failed: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_profile(label: &str) -> (std::path::PathBuf, ProviderManager) {
        let path = std::env::temp_dir().join(format!(
            "whiplash-providers-{label}-{}.sqlite",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let manager = ProviderManager::open(&path).unwrap();
        (path, manager)
    }

    #[test]
    fn add_list_remove_providers() {
        let (path, manager) = temp_profile("crud");
        manager.add("deepseek", "sk-a").unwrap();
        manager.add("openai", "sk-b").unwrap();

        let listed = manager.list().unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].name, "deepseek");
        assert!(listed.iter().all(|p| p.has_key));

        manager.remove("deepseek").unwrap();
        let listed = manager.list().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "openai");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn add_rejects_empty_fields() {
        let (path, manager) = temp_profile("empty");
        assert!(manager.add("", "sk-a").is_err());
        assert!(manager.add("deepseek", "").is_err());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn connect_requires_gateway_config() {
        let (path, manager) = temp_profile("connect");
        manager.add("deepseek", "sk-a").unwrap();
        // No gateway.admin_api_key / agent_name → connect fails closed.
        assert!(manager.connect("deepseek").is_err());
        let _ = std::fs::remove_file(&path);
    }
}
