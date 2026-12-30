#![cfg(unix)]

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use whiplash::backend::Patch;
use whiplash::task::PolicyConfig;
use whiplash::workspace;

fn temp_root(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "whiplash-edge-{label}-{}-{nonce}",
        std::process::id()
    ));
    fs::create_dir_all(&path).unwrap();
    path
}

#[cfg(unix)]
#[test]
fn dangling_symlink_patch_cannot_write_outside_workspace() {
    use std::os::unix::fs::symlink;

    let root = temp_root("dangling-symlink");
    let workspace_path = root.join("workspace");
    fs::create_dir_all(&workspace_path).unwrap();
    let outside = root.join("outside-target");
    symlink(&outside, workspace_path.join("link")).unwrap();
    let patch = Patch {
        path: PathBuf::from("link"),
        content: "must not escape".to_string(),
    };
    let error =
        workspace::apply_patch_with_policy(&workspace_path, &patch, &PolicyConfig::default())
            .unwrap_err();
    assert!(error.contains("symlink"));
    assert!(!outside.exists());
    let _ = fs::remove_dir_all(root);
}
