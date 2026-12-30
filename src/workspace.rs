use crate::backend::Patch;
use crate::diff;
use crate::policy;
use crate::task::PolicyConfig;
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub type Snapshot = HashMap<PathBuf, Vec<u8>>;

pub fn isolate(fixture: &Path, run_dir: &Path) -> Result<PathBuf, String> {
    isolate_with_policy(fixture, run_dir, &PolicyConfig::default())
}

pub fn isolate_with_policy(
    fixture: &Path,
    run_dir: &Path,
    config: &PolicyConfig,
) -> Result<PathBuf, String> {
    let source = fixture
        .canonicalize()
        .map_err(|error| format!("cannot resolve fixture {}: {error}", fixture.display()))?;
    if !source.is_dir() {
        return Err(format!("fixture is not a directory: {}", source.display()));
    }
    let workspace = run_dir.join("workspace");
    if workspace.exists() {
        return Err(format!("workspace already exists: {}", workspace.display()));
    }
    copy_dir_with_policy(&source, &workspace, "", config)?;
    Ok(workspace)
}

pub fn copy_dir(source: &Path, destination: &Path) -> Result<(), String> {
    copy_dir_with_policy(source, destination, "", &PolicyConfig::default())
}

fn copy_dir_with_policy(
    source: &Path,
    destination: &Path,
    relative: &str,
    config: &PolicyConfig,
) -> Result<(), String> {
    fs::create_dir_all(destination)
        .map_err(|error| format!("cannot create {}: {error}", destination.display()))?;
    let entries = fs::read_dir(source)
        .map_err(|error| format!("cannot read {}: {error}", source.display()))?;
    for entry in entries {
        let entry = entry.map_err(|error| format!("cannot read fixture entry: {error}"))?;
        let name = entry.file_name();
        let name_text = name.to_string_lossy();
        if name_text == ".git" || name_text == "__pycache__" {
            continue;
        }
        let entry_relative = if relative.is_empty() {
            name_text.to_string()
        } else {
            format!("{relative}/{name_text}")
        };
        if policy::is_excluded(&entry_relative, &name_text, config) {
            continue;
        }
        let file_type = entry
            .file_type()
            .map_err(|error| format!("cannot inspect {}: {error}", entry.path().display()))?;
        if file_type.is_symlink() {
            continue;
        }
        let target = destination.join(&name);
        if file_type.is_dir() {
            copy_dir_with_policy(&entry.path(), &target, &entry_relative, config)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &target).map_err(|error| {
                format!(
                    "cannot copy {} to {}: {error}",
                    entry.path().display(),
                    target.display()
                )
            })?;
        }
    }
    Ok(())
}

pub fn apply_patch(workspace: &Path, patch: &Patch) -> Result<(), String> {
    apply_patch_with_policy(workspace, patch, &PolicyConfig::default())
}

pub fn apply_patch_with_policy(
    workspace: &Path,
    patch: &Patch,
    config: &PolicyConfig,
) -> Result<(), String> {
    let root = workspace
        .canonicalize()
        .map_err(|error| format!("cannot resolve workspace: {error}"))?;
    for component in patch.path.components() {
        match component {
            Component::Normal(_) | Component::CurDir => {}
            _ => {
                return Err(format!(
                    "patch path must be relative and cannot contain '..': {}",
                    patch.path.display()
                ));
            }
        }
    }
    let target = root.join(&patch.path);
    reject_symlink(&target)?;
    policy::ensure_path_allowed(&root, &target, config)?;
    if target.exists() {
        let canonical = target
            .canonicalize()
            .map_err(|error| format!("cannot resolve patch target: {error}"))?;
        if !canonical.starts_with(&root) {
            return Err("patch target escapes the workspace".to_string());
        }
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("cannot create patch directory: {error}"))?;
        let canonical_parent = parent
            .canonicalize()
            .map_err(|error| format!("cannot resolve patch directory: {error}"))?;
        if !canonical_parent.starts_with(&root) {
            return Err("patch directory escapes the workspace".to_string());
        }
    }
    reject_symlink(&target)?;
    let content = if diff::looks_like_diff(&patch.content) {
        let original = if target.exists() {
            fs::read_to_string(&target).map_err(|error| {
                format!("cannot read patch target {}: {error}", target.display())
            })?
        } else {
            String::new()
        };
        let file_diff = diff::parse_unified_diff(&patch.content)?;
        diff::apply_unified_diff(&original, &file_diff)?
    } else {
        patch.content.clone()
    };
    fs::write(&target, &content)
        .map_err(|error| format!("cannot write patch target {}: {error}", target.display()))?;
    Ok(())
}

fn reject_symlink(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => Err(format!(
            "patch target must not be a symlink: {}",
            path.display()
        )),
        Ok(_) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!(
            "cannot inspect patch target {}: {error}",
            path.display()
        )),
    }
}

pub fn snapshot(workspace: &Path) -> Result<Snapshot, String> {
    let root = workspace
        .canonicalize()
        .map_err(|error| format!("cannot resolve workspace: {error}"))?;
    let mut snapshot = HashMap::new();
    snapshot_dir(&root, &root, &mut snapshot)?;
    Ok(snapshot)
}

fn snapshot_dir(root: &Path, current: &Path, snapshot: &mut Snapshot) -> Result<(), String> {
    for entry in
        fs::read_dir(current).map_err(|error| format!("cannot read snapshot directory: {error}"))?
    {
        let entry = entry.map_err(|error| format!("cannot read snapshot entry: {error}"))?;
        let name = entry.file_name();
        let name_text = name.to_string_lossy();
        if name_text == ".git" || name_text == "__pycache__" || name_text == "lock" {
            continue;
        }
        let file_type = entry
            .file_type()
            .map_err(|error| format!("cannot inspect snapshot entry: {error}"))?;
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            snapshot_dir(root, &entry.path(), snapshot)?;
        } else if file_type.is_file() {
            let relative = entry
                .path()
                .strip_prefix(root)
                .map_err(|error| error.to_string())?
                .to_path_buf();
            snapshot.insert(
                relative,
                fs::read(entry.path()).map_err(|error| error.to_string())?,
            );
        }
    }
    Ok(())
}

pub fn restore_snapshot(workspace: &Path, original: &Snapshot) -> Result<(), String> {
    let root = workspace
        .canonicalize()
        .map_err(|error| format!("cannot resolve workspace: {error}"))?;
    let current = snapshot(workspace)?;
    for (relative, _) in current {
        if !original.contains_key(&relative) {
            fs::remove_file(root.join(relative))
                .map_err(|error| format!("cannot remove new workspace file: {error}"))?;
        }
    }
    for (relative, contents) in original {
        let target = root.join(relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("cannot restore parent directory: {error}"))?;
        }
        fs::write(target, contents)
            .map_err(|error| format!("cannot restore workspace file: {error}"))?;
    }
    Ok(())
}
