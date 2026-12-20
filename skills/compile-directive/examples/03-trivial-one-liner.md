# 03 — Trivial one-liner (fast path)

## Raw input

```text
rename getUserName to getUsername in src/user.ts
```

## Context JSON (from gather-context.cjs)

```json
{
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "root": "/home/dev/shop",
  "branch": "main",
  "dirty": false,
  "stack": ["node"],
  "commands": {"test": "npm run test", "build": "npm run build", "lint": "npm run lint"},
  "has_ci": true,
  "top_level": ["package.json", "src", "tests"],
  "candidate_paths": ["src/user.ts", "src/auth.ts"]
}
```

## Compiled output

```json
{
  "schema_version": 2,
  "directive_id": "20261220-rename-get-username",
  "title": "Rename getUserName to getUsername",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "builder",
  "mode": "existing",
  "complexity": "fast",
  "authority": "scoped_write",
  "raw_intent": "rename getUserName to getUsername in src/user.ts",
  "objective": "src/user.ts exports getUsername instead of getUserName.",
  "scope_in": ["src/user.ts"],
  "scope_out": ["src/auth.ts"],
  "actions": [
    "INSPECT src/user.ts",
    "REFACTOR src/user.ts -> rename getUserName to getUsername"
  ],
  "constraints": [
    "PRESERVE the function behavior",
    "REJECT renames in other files unless the build fails (keeps the diff to one file)"
  ],
  "budget": {"max_files_changed": 1, "max_retries": 1},
  "acceptance": [
    "src/user.ts contains getUsername and no occurrence of getUserName",
    "RUN: npm run build -> exit 0"
  ],
  "acceptance_commands": ["npm run build"],
  "assumptions": []
}
```

## Why

One named edit in one named file qualifies as `fast`: it skips the human preview and stays inside a one-file budget.
