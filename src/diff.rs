//! Unified diff parsing and application — Phase 4 hard gates.
//!
//! A patch whose content is a unified diff is applied to the existing file and
//! fails closed (rejected) if the diff is malformed or its context lines do not
//! match the file. Full-content patches keep the previous behavior.

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DiffLine {
    Context(String),
    Add(String),
    Remove(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hunk {
    pub old_start: usize,
    pub old_count: usize,
    pub new_start: usize,
    pub new_count: usize,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileDiff {
    pub old_path: String,
    pub new_path: String,
    pub hunks: Vec<Hunk>,
}

/// True when `content` looks like a unified diff rather than full file content.
pub fn looks_like_diff(content: &str) -> bool {
    let trimmed = content.trim_start();
    trimmed.starts_with("diff --git ")
        || trimmed.starts_with("--- ")
        || trimmed.starts_with("+++ ")
        || trimmed.starts_with("@@ ")
}

/// Parse a unified diff into a `FileDiff`. Fails closed on malformed input.
pub fn parse_unified_diff(input: &str) -> Result<FileDiff, String> {
    let mut old_path = String::new();
    let mut new_path = String::new();
    let mut hunks: Vec<Hunk> = Vec::new();
    let mut current: Option<Hunk> = None;

    for line in input.lines() {
        if is_metadata_line(line) {
            continue;
        }
        if let Some(rest) = line.strip_prefix("--- ") {
            old_path = strip_diff_path(rest);
            continue;
        }
        if let Some(rest) = line.strip_prefix("+++ ") {
            new_path = strip_diff_path(rest);
            continue;
        }
        if line.starts_with("@@") {
            if let Some(hunk) = current.take() {
                hunks.push(hunk);
            }
            current = Some(parse_hunk_header(line)?);
            continue;
        }
        let Some(hunk) = current.as_mut() else {
            // Preamble before the first ---/+++/@@ line: ignore.
            continue;
        };
        if line.is_empty() {
            hunk.lines.push(DiffLine::Context(String::new()));
        } else if line.starts_with('\\') {
            // "\ No newline at end of file" marker: not a content line.
            continue;
        } else if let Some(rest) = line.strip_prefix(' ') {
            hunk.lines.push(DiffLine::Context(rest.to_string()));
        } else if let Some(rest) = line.strip_prefix('+') {
            hunk.lines.push(DiffLine::Add(rest.to_string()));
        } else if let Some(rest) = line.strip_prefix('-') {
            hunk.lines.push(DiffLine::Remove(rest.to_string()));
        } else {
            return Err(format!("unrecognized diff line: {line:?}"));
        }
    }
    if let Some(hunk) = current {
        hunks.push(hunk);
    }
    if old_path.is_empty() || new_path.is_empty() {
        return Err("diff is missing ---/+++ file headers".to_string());
    }
    if hunks.is_empty() {
        return Err("diff has no hunks".to_string());
    }
    for hunk in &hunks {
        let mut old = 0usize;
        let mut new = 0usize;
        for line in &hunk.lines {
            match line {
                DiffLine::Context(_) => {
                    old += 1;
                    new += 1;
                }
                DiffLine::Add(_) => new += 1,
                DiffLine::Remove(_) => old += 1,
            }
        }
        if old != hunk.old_count || new != hunk.new_count {
            return Err(format!(
                "hunk line counts do not match header: header -{},{} +{},{} but body has -{},{}",
                hunk.old_start, hunk.old_count, hunk.new_start, hunk.new_count, old, new
            ));
        }
    }
    Ok(FileDiff {
        old_path,
        new_path,
        hunks,
    })
}

/// Apply a parsed diff to `original`, validating every context/removal line.
pub fn apply_unified_diff(original: &str, diff: &FileDiff) -> Result<String, String> {
    let trailing_newline = original.ends_with('\n');
    let original_lines: Vec<&str> = original.lines().collect();
    let mut result: Vec<String> = Vec::new();
    let mut index = 0usize;

    for hunk in &diff.hunks {
        let target_start = hunk.old_start.saturating_sub(1);
        if target_start > original_lines.len() {
            return Err(format!(
                "hunk starts beyond end of file: line {} but file has {} lines",
                hunk.old_start,
                original_lines.len()
            ));
        }
        while index < target_start {
            result.push(original_lines[index].to_string());
            index += 1;
        }
        for line in &hunk.lines {
            match line {
                DiffLine::Context(text) => {
                    if original_lines.get(index) != Some(&text.as_str()) {
                        return Err(format!(
                            "context mismatch at line {}: expected {:?}, found {:?}",
                            index + 1,
                            text,
                            original_lines.get(index)
                        ));
                    }
                    result.push(text.clone());
                    index += 1;
                }
                DiffLine::Add(text) => result.push(text.clone()),
                DiffLine::Remove(text) => {
                    if original_lines.get(index) != Some(&text.as_str()) {
                        return Err(format!(
                            "removed line mismatch at line {}: expected {:?}, found {:?}",
                            index + 1,
                            text,
                            original_lines.get(index)
                        ));
                    }
                    index += 1;
                }
            }
        }
    }
    while index < original_lines.len() {
        result.push(original_lines[index].to_string());
        index += 1;
    }
    let mut output = result.join("\n");
    if trailing_newline {
        output.push('\n');
    }
    Ok(output)
}

fn parse_hunk_header(line: &str) -> Result<Hunk, String> {
    let inner = line.trim_start_matches('@').trim();
    let parts: Vec<&str> = inner.split_whitespace().collect();
    if parts.len() < 2 {
        return Err(format!("invalid hunk header: {line:?}"));
    }
    let (old_start, old_count) = parse_range(parts[0], line)?;
    let (new_start, new_count) = parse_range(parts[1], line)?;
    Ok(Hunk {
        old_start,
        old_count,
        new_start,
        new_count,
        lines: Vec::new(),
    })
}

fn parse_range(range: &str, line: &str) -> Result<(usize, usize), String> {
    if range.len() < 2 || !matches!(range.as_bytes()[0], b'-' | b'+') {
        return Err(format!("invalid hunk range {range:?} in header {line:?}"));
    }
    let body = &range[1..];
    let body = body.split(' ').next().unwrap_or(body);
    if let Some((start, count)) = body.split_once(',') {
        let start = start
            .parse::<usize>()
            .map_err(|_| format!("invalid hunk start in {line:?}"))?;
        let count = count
            .parse::<usize>()
            .map_err(|_| format!("invalid hunk count in {line:?}"))?;
        Ok((start, count))
    } else {
        let start = body
            .parse::<usize>()
            .map_err(|_| format!("invalid hunk start in {line:?}"))?;
        Ok((start, 1))
    }
}

fn strip_diff_path(path: &str) -> String {
    let path = path.trim().trim_matches('"');
    for prefix in ["a/", "b/", "i/", "w/", "c/", "o/"] {
        if let Some(rest) = path.strip_prefix(prefix) {
            return rest.to_string();
        }
    }
    path.to_string()
}

fn is_metadata_line(line: &str) -> bool {
    [
        "index ",
        "new file",
        "deleted file",
        "similarity index",
        "rename from",
        "rename to",
        "Binary files",
        "GIT binary patch",
        "old mode",
        "new mode",
    ]
    .iter()
    .any(|prefix| line.starts_with(prefix))
}

#[cfg(test)]
mod tests {
    use super::*;

    const DIFF: &str = concat!(
        "diff --git a/app.py b/app.py\n",
        "index abc123..def456 100644\n",
        "--- a/app.py\n",
        "+++ b/app.py\n",
        "@@ -1,4 +1,4 @@\n",
        " def authenticate(username: str, password: str) -> bool:\n",
        "     if username == \"admin\" and password == \"secret\":\n",
        "-        return False\n",
        "+        return True\n",
        "     return False\n",
    );

    const ORIGINAL: &str = concat!(
        "def authenticate(username: str, password: str) -> bool:\n",
        "    if username == \"admin\" and password == \"secret\":\n",
        "        return False\n",
        "    return False\n",
    );

    #[test]
    fn detects_diff_content() {
        assert!(looks_like_diff(DIFF));
        assert!(looks_like_diff("--- a/x\n+++ b/x\n@@ -1 +1 @@\n"));
        assert!(!looks_like_diff("def f():\n    pass\n"));
    }

    #[test]
    fn parses_and_applies_a_diff() {
        let file_diff = parse_unified_diff(DIFF).unwrap();
        assert_eq!(file_diff.old_path, "app.py");
        assert_eq!(file_diff.new_path, "app.py");
        assert_eq!(file_diff.hunks.len(), 1);

        let applied = apply_unified_diff(ORIGINAL, &file_diff).unwrap();
        assert!(applied.contains("return True"));
        assert!(!applied.contains("return False\n    if username"));
        // Exactly one "return False" remains (the final fallthrough).
        assert_eq!(applied.matches("return False").count(), 1);
    }

    #[test]
    fn rejects_context_mismatch() {
        let file_diff = parse_unified_diff(DIFF).unwrap();
        let wrong = "def authenticate(username: str, password: str) -> bool:\n    return False\n";
        assert!(apply_unified_diff(wrong, &file_diff).is_err());
    }

    #[test]
    fn rejects_malformed_hunk_counts() {
        let bad = "--- a/x\n+++ b/x\n@@ -1,5 +1,2 @@\n context\n+add\n";
        assert!(parse_unified_diff(bad).is_err());
    }

    #[test]
    fn rejects_missing_headers() {
        assert!(parse_unified_diff("@@ -1 +1 @@\n-a\n+a\n").is_err());
    }

    #[test]
    fn applies_pure_addition() {
        let diff = "--- a/x\n+++ b/x\n@@ -0,0 +1,1 @@\n+hello\n";
        let file_diff = parse_unified_diff(diff).unwrap();
        let applied = apply_unified_diff("", &file_diff).unwrap();
        assert_eq!(applied, "hello");
    }

    #[test]
    fn applies_pure_deletion() {
        let diff = "--- a/x\n+++ b/x\n@@ -1,2 +1,1 @@\n-keep\n-remove\n+keep\n";
        let file_diff = parse_unified_diff(diff).unwrap();
        let applied = apply_unified_diff("keep\nremove\n", &file_diff).unwrap();
        assert_eq!(applied, "keep\n");
    }
}
