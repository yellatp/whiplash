use crate::redact::Redactor;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct ContextConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub json: Option<JsonContextSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub markdown: Option<MarkdownContextSource>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct JsonContextSource {
    pub path: PathBuf,
    #[serde(default)]
    pub select: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MarkdownContextSource {
    pub path: PathBuf,
    #[serde(default)]
    pub sections: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct ContextBundle {
    #[serde(default)]
    pub json: Vec<JsonContextSelection>,
    #[serde(default)]
    pub markdown: Vec<MarkdownContextSection>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct JsonContextSelection {
    pub path: String,
    pub value: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MarkdownContextSection {
    pub heading: String,
    pub content: String,
}

impl ContextConfig {
    pub fn validate(&self) -> Result<(), String> {
        if let Some(source) = &self.json {
            if source.path.as_os_str().is_empty() {
                return Err("JSON context path is required".to_string());
            }
            if source.select.is_empty() {
                return Err("JSON context requires explicit selectors".to_string());
            }
            for selector in &source.select {
                validate_json_pointer(selector)?;
            }
        }
        if let Some(source) = &self.markdown {
            if source.path.as_os_str().is_empty() {
                return Err("Markdown context path is required".to_string());
            }
            if source.sections.is_empty() {
                return Err("Markdown context requires explicit sections".to_string());
            }
            if source
                .sections
                .iter()
                .any(|section| section.trim().is_empty())
            {
                return Err("Markdown context section cannot be empty".to_string());
            }
        }
        Ok(())
    }
}

pub fn load(config: &ContextConfig) -> Result<ContextBundle, String> {
    config.validate()?;
    let redactor = Redactor::new();
    let mut bundle = ContextBundle::default();
    if let Some(source) = &config.json {
        let text = fs::read_to_string(&source.path).map_err(|error| {
            format!(
                "cannot read JSON context {}: {error}",
                source.path.display()
            )
        })?;
        let value: Value = serde_json::from_str(&text)
            .map_err(|error| format!("invalid JSON context {}: {error}", source.path.display()))?;
        let mut selections = project_json_value(&value, &source.select)?;
        for selection in &mut selections {
            selection.value = redactor.redact_json(selection.value.clone());
            let findings = redactor.scan_json(&selection.value);
            if !findings.is_empty() {
                return Err(format!(
                    "secret scan blocked JSON context: {}",
                    findings.join(", ")
                ));
            }
        }
        bundle.json = selections;
    }
    if let Some(source) = &config.markdown {
        let text = fs::read_to_string(&source.path).map_err(|error| {
            format!(
                "cannot read Markdown context {}: {error}",
                source.path.display()
            )
        })?;
        let mut sections = project_markdown(&text, &source.sections)?;
        for section in &mut sections {
            section.content = redactor.redact_text(&section.content);
            let findings = redactor.scan_text(&section.content);
            if !findings.is_empty() {
                return Err(format!(
                    "secret scan blocked Markdown context: {}",
                    findings.join(", ")
                ));
            }
        }
        bundle.markdown = sections;
    }
    Ok(bundle)
}

pub fn project_json_value(
    input: &Value,
    selectors: &[String],
) -> Result<Vec<JsonContextSelection>, String> {
    if selectors.is_empty() {
        return Err("JSON context requires explicit selectors".to_string());
    }
    let mut selections = Vec::new();
    for selector in selectors {
        validate_json_pointer(selector)?;
        let value = input
            .pointer(selector)
            .ok_or_else(|| format!("JSON context selector did not match: {selector}"))?;
        selections.push(JsonContextSelection {
            path: selector.clone(),
            value: value.clone(),
        });
    }
    Ok(selections)
}

pub fn project_markdown(
    input: &str,
    selectors: &[String],
) -> Result<Vec<MarkdownContextSection>, String> {
    if selectors.is_empty() {
        return Err("Markdown context requires explicit sections".to_string());
    }
    let lines: Vec<&str> = input.lines().collect();
    let mut headings = Vec::new();
    for (index, line) in lines.iter().enumerate() {
        let trimmed = line.trim_start();
        let level = trimmed
            .chars()
            .take_while(|character| *character == '#')
            .count();
        if level == 0 || level > 6 {
            continue;
        }
        let remainder = &trimmed[level..];
        if !remainder.starts_with(' ') {
            continue;
        }
        let title = remainder.trim();
        if !title.is_empty() {
            headings.push(ParsedHeading {
                level,
                title: title.to_string(),
                start: index,
            });
        }
    }
    if headings.is_empty() {
        return Err("Markdown context has no selectable headings".to_string());
    }
    let mut sections = Vec::new();
    for (index, heading) in headings.iter().enumerate() {
        let end = headings
            .iter()
            .skip(index + 1)
            .find(|next| next.level <= heading.level)
            .map(|next| next.start)
            .unwrap_or(lines.len());
        sections.push(ParsedSection {
            level: heading.level,
            heading: heading.title.clone(),
            content: lines[heading.start..end].join("\n"),
        });
    }
    let mut selected = Vec::new();
    for selector in selectors {
        let normalized = normalize_heading(selector);
        let index = sections
            .iter()
            .position(|section| section.heading == normalized)
            .ok_or_else(|| format!("Markdown context section did not match: {selector}"))?;
        if sections[index].level == 1 {
            return Err("select a Markdown section below the document title".to_string());
        }
        if !selected.contains(&index) {
            selected.push(index);
        }
    }
    Ok(selected
        .into_iter()
        .map(|index| MarkdownContextSection {
            heading: sections[index].heading.clone(),
            content: sections[index].content.clone(),
        })
        .collect())
}

fn validate_json_pointer(selector: &str) -> Result<(), String> {
    if selector.len() <= 1 || !selector.starts_with('/') {
        return Err(format!(
            "JSON context selector must identify a field below the root: {selector}"
        ));
    }
    let bytes = selector.as_bytes();
    for (index, byte) in bytes.iter().enumerate() {
        if *byte == b'~' {
            let valid = matches!(bytes.get(index + 1), Some(b'0' | b'1'));
            if !valid {
                return Err(format!("invalid JSON Pointer escape in: {selector}"));
            }
        }
    }
    Ok(())
}

fn normalize_heading(selector: &str) -> String {
    selector
        .trim()
        .trim_start_matches('#')
        .trim_start()
        .to_string()
}

struct ParsedHeading {
    level: usize,
    title: String,
    start: usize,
}

struct ParsedSection {
    level: usize,
    heading: String,
    content: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn json_projection_is_explicit_and_scoped() {
        let input = json!({
            "project_name": "whiplash",
            "overall_completion": 38,
            "phases": [{"id": "phase-3", "requirements": ["private"]}],
        });
        let selected = project_json_value(
            &input,
            &[
                "/project_name".to_string(),
                "/overall_completion".to_string(),
            ],
        )
        .unwrap();
        assert_eq!(selected.len(), 2);
        assert_eq!(selected[0].value, json!("whiplash"));
        assert_eq!(selected[1].value, json!(38));
        assert!(project_json_value(&input, &[]).is_err());
        assert!(project_json_value(&input, &["".to_string()]).is_err());
        assert!(project_json_value(&input, &["/missing".to_string()]).is_err());
    }

    #[test]
    fn markdown_projection_selects_sections_not_the_document() {
        let input =
            "# Project\n\n## 1. Overview\nshort\n\n## 2. Phases\nlarge\n\n### REQ-1\nnested\n";
        let selected = project_markdown(input, &["1. Overview".to_string()]).unwrap();
        assert_eq!(selected.len(), 1);
        assert!(selected[0].content.contains("short"));
        assert!(!selected[0].content.contains("large"));
        assert!(project_markdown(input, &[]).is_err());
        assert!(project_markdown(input, &["Project".to_string()]).is_err());
        assert!(project_markdown(input, &["missing".to_string()]).is_err());
    }
}
