//! Selective retrieval: auto-select the relevant workspace files for a prompt,
//! instead of sending a full declared context every turn.
//!
//! Indexes the workspace (path, size, lightweight symbol lines), scores each
//! file against the prompt (explicit file mention > stem match > symbol overlap),
//! and returns the top matches within size/count bounds.

use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Limits {
    pub max_files: usize,
    pub max_bytes: u64,
    pub max_bytes_per_file: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_files: 8,
            max_bytes: 64 * 1024,
            max_bytes_per_file: 8 * 1024,
        }
    }
}

#[derive(Debug, Clone)]
struct FileEntry {
    path: String,
    size: u64,
    symbols: String,
}

/// Walk the workspace and index files (skipping `.git`, caches, and the lock).
fn index_workspace(workspace: &Path) -> Result<Vec<FileEntry>, String> {
    let root = workspace
        .canonicalize()
        .map_err(|error| format!("cannot resolve workspace: {error}"))?;
    let mut entries = Vec::new();
    walk(&root, &root, &mut entries)?;
    Ok(entries)
}

fn walk(root: &Path, dir: &Path, entries: &mut Vec<FileEntry>) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|error| format!("cannot read {dir:?}: {error}"))? {
        let entry = entry.map_err(|error| error.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "__pycache__" || name == "lock" || name == "target" {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            walk(root, &path, entries)?;
        } else if path.is_file() {
            let rel = path
                .strip_prefix(root)
                .map_err(|error| error.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let content = fs::read_to_string(&path).unwrap_or_default();
            let size = content.len() as u64;
            let symbols = extract_symbols(&content);
            entries.push(FileEntry {
                path: rel,
                size,
                symbols,
            });
        }
    }
    Ok(())
}

fn extract_symbols(content: &str) -> String {
    content
        .lines()
        .filter(|line| {
            let trimmed = line.trim_start();
            [
                "def ",
                "class ",
                "import ",
                "from ",
                "fn ",
                "pub fn ",
                "pub struct ",
                "interface ",
                "function ",
                "type ",
            ]
            .iter()
            .any(|prefix| trimmed.starts_with(prefix))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Relevance score: explicit file mention dominates, then stem match, then
/// symbol/keyword overlap.
fn score(entry: &FileEntry, prompt_lower: &str) -> u32 {
    let path_lower = entry.path.to_lowercase();
    let mut value = 0;
    if prompt_lower.contains(&path_lower) {
        value += 1000;
    }
    let stem = path_lower.rsplit('/').next().unwrap_or(&path_lower);
    let stem = stem.split('.').next().unwrap_or(stem);
    if !stem.is_empty() && prompt_lower.contains(stem) {
        value += 500;
    }
    for word in prompt_lower.split(|c: char| !c.is_alphanumeric() && c != '_' && c != '.') {
        if word.len() >= 3 && entry.symbols.to_lowercase().contains(word) {
            value += 10;
        }
    }
    value
}

/// Select the relevant files for a prompt, returning `(path, content)` pairs.
pub fn select_files(
    workspace: &Path,
    prompt: &str,
    limits: &Limits,
) -> Result<Vec<(String, String)>, String> {
    let entries = index_workspace(workspace)?;
    let prompt_lower = prompt.to_lowercase();
    let mut scored: Vec<(u32, &FileEntry)> = entries
        .iter()
        .map(|entry| (score(entry, &prompt_lower), entry))
        .collect();
    scored.sort_by_key(|entry| std::cmp::Reverse(entry.0));

    let mut selected = Vec::new();
    let mut total = 0u64;
    for (value, entry) in scored {
        if value == 0 {
            continue;
        }
        if selected.len() >= limits.max_files {
            break;
        }
        if total + entry.size > limits.max_bytes {
            break;
        }
        let content = fs::read_to_string(workspace.join(&entry.path)).unwrap_or_default();
        let content = bounded_head(&content, limits.max_bytes_per_file);
        selected.push((entry.path.clone(), content));
        total += entry.size;
    }
    Ok(selected)
}

/// Render selected files as a compact context block.
pub fn render_selected(files: &[(String, String)]) -> String {
    let mut out = String::new();
    for (path, content) in files {
        out.push_str(&format!("### {path}\n{content}\n\n"));
    }
    out.trim_end().to_string()
}

/// Keep the head of a text block (most relevant for source files: imports and
/// top-level declarations come first) with a truncation marker.
fn bounded_head(text: &str, max_chars: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= max_chars {
        return text.to_string();
    }
    let mut out: String = chars[..max_chars].iter().collect();
    out.push_str("\n...[truncated]...");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace_with_files() -> std::path::PathBuf {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("whiplash-selective-{}-{nonce}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("app.py"),
            "def authenticate(username, password):\n    return False\n",
        )
        .unwrap();
        fs::write(
            dir.join("test_app.py"),
            "import app\nassert app.authenticate(\"admin\", \"secret\")\n",
        )
        .unwrap();
        fs::write(dir.join("README.md"), "# Notes\nThis is documentation.\n").unwrap();
        dir
    }

    #[test]
    fn selects_explicitly_mentioned_file() {
        let dir = workspace_with_files();
        let selected = select_files(&dir, "fix app.py authentication", &Limits::default()).unwrap();
        assert!(selected.iter().any(|(p, _)| p == "app.py"));
        // test_app.py and README.md are not top picks for an app.py-focused prompt.
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn selects_by_symbol_overlap() {
        let dir = workspace_with_files();
        let selected = select_files(
            &dir,
            "the authenticate function is broken",
            &Limits::default(),
        )
        .unwrap();
        assert!(selected.iter().any(|(p, _)| p == "app.py"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn no_relevant_files_yields_empty() {
        let dir = workspace_with_files();
        let selected = select_files(&dir, "zzz_unrelated_topic", &Limits::default()).unwrap();
        assert!(selected.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn bounded_head_truncates_large_files() {
        let dir = workspace_with_files();
        fs::write(dir.join("big.py"), format!("{}\n", "x = 1".repeat(5000))).unwrap();
        let selected = select_files(&dir, "big.py", &Limits::default()).unwrap();
        let content = selected
            .iter()
            .find(|(p, _)| p == "big.py")
            .map(|(_, c)| c)
            .unwrap();
        assert!(content.contains("[truncated]"));
        assert!(content.chars().count() <= Limits::default().max_bytes_per_file + 64);
        let _ = fs::remove_dir_all(&dir);
    }
}
