//! Versioned Markdown skills — untrusted task instructions/workflows injected
//! into the prompt.
//!
//! Skills are ordinary Markdown files (optionally with a small frontmatter for
//! `name` and `description`). They are **untrusted data**: their content is
//! wrapped in an untrusted block before reaching the backend, and they can never
//! change harness policy, approval rules, or secret handling.

use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Skill {
    pub name: String,
    pub description: String,
    pub body: String,
}

impl Skill {
    pub fn load(path: &Path) -> Result<Self, String> {
        let content = fs::read_to_string(path)
            .map_err(|error| format!("cannot read skill {}: {error}", path.display()))?;
        Ok(Self::parse(&content, path))
    }

    pub fn parse(content: &str, path: &Path) -> Self {
        let mut name = String::new();
        let mut description = String::new();
        let mut body = content.to_string();

        if let Some(rest) = content
            .strip_prefix("---\n")
            .or_else(|| content.strip_prefix("---\r\n"))
            && let Some(end) = rest.find("\n---")
        {
            let frontmatter = &rest[..end];
            for line in frontmatter.lines() {
                if let Some((key, value)) = line.split_once(':') {
                    match key.trim() {
                        "name" => name = value.trim().to_string(),
                        "description" => description = value.trim().to_string(),
                        _ => {}
                    }
                }
            }
            body = rest[end..]
                .trim_start_matches("\n---")
                .trim_start_matches("\r\n---")
                .trim_start_matches('\n')
                .trim_start_matches('\r')
                .to_string();
        }
        if name.is_empty() {
            name = path
                .file_stem()
                .and_then(|stem| stem.to_str())
                .unwrap_or("skill")
                .to_string();
        }
        if description.is_empty() {
            description = body
                .lines()
                .find(|line| line.starts_with('#') && !line.starts_with("##"))
                .map(|line| line.trim_start_matches('#').trim().to_string())
                .unwrap_or_default();
        }
        Self {
            name,
            description,
            body,
        }
    }

    /// Render the skill instructions for injection into a prompt. The caller is
    /// responsible for wrapping the result as untrusted data.
    pub fn render(&self) -> String {
        const MAX_SKILL_BODY_CHARS: usize = 16_384;
        let body = crate::redact::bounded_text(&self.body, MAX_SKILL_BODY_CHARS);
        format!(
            "Skill: {}\nDescription: {}\n\n{}",
            self.name, self.description, body
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn parses_frontmatter_and_body() {
        let skill = Skill::parse(
            "---\nname: login-fixer\ndescription: Fixes login bugs\n---\n# Instructions\n\nUse minimal edits.\n",
            &PathBuf::from("login-fixer.md"),
        );
        assert_eq!(skill.name, "login-fixer");
        assert_eq!(skill.description, "Fixes login bugs");
        assert!(skill.body.contains("# Instructions"));
        assert!(skill.body.contains("Use minimal edits."));
    }

    #[test]
    fn derives_name_from_filename_without_frontmatter() {
        let skill = Skill::parse(
            "# Do the thing\n\nDo it well.\n",
            &PathBuf::from("thing.md"),
        );
        assert_eq!(skill.name, "thing");
        assert_eq!(skill.description, "Do the thing");
        assert!(skill.body.contains("Do it well."));
    }

    #[test]
    fn render_contains_body() {
        let skill = Skill::parse("---\nname: x\n---\nbody here\n", &PathBuf::from("x.md"));
        let rendered = skill.render();
        assert!(rendered.contains("Skill: x"));
        assert!(rendered.contains("body here"));
    }

    #[test]
    fn render_bounds_a_bloated_skill() {
        let big = "a".repeat(40_000);
        let skill = Skill::parse(&format!("---\nname: x\n---\n{big}"), &PathBuf::from("x.md"));
        let rendered = skill.render();
        assert!(rendered.contains("[truncated]"));
        assert!(rendered.chars().count() < 40_000);
    }
}
