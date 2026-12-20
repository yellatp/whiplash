# 05 — BLOCKED case (missing scope)

## Raw input

```text
fix the login bug
```

## Context JSON (from gather-context.cjs)

```json
{
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "root": "/home/dev/shop",
  "branch": "main",
  "dirty": false,
  "stack": ["node"],
  "commands": {"test": "npm run test", "build": "npm run build", "lint": null},
  "has_ci": false,
  "top_level": ["package.json", "server.js"],
  "candidate_paths": []
}
```

## Compiled output

```text
BLOCKED: MISSING scope_in. Supply the file or module that handles login.
```

## Why

No file is named and no candidate path matches "login", so `scope_in` cannot be filled without guessing; the compiler stops and names what the human needs to supply.
