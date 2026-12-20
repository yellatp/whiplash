# 04 — Multi-task message

## Raw input

```text
add dark mode to the settings page and also fix the lint errors in the sidebar, and update the README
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
  "top_level": ["README.md", "package.json", "src"],
  "candidate_paths": [
    "src/pages/Settings.tsx",
    "src/components/Sidebar.tsx",
    "src/styles/theme.css",
    "README.md"
  ]
}
```

## Compiled output

```json
{
  "schema_version": 1,
  "directive_id": "20261220-dark-mode-lint-readme",
  "title": "Add settings dark mode, clear sidebar lint errors, update README",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "builder",
  "mode": "existing",
  "complexity": "standard",
  "authority": "scoped_write",
  "raw_intent": "add dark mode to the settings page and also fix the lint errors in the sidebar, and update the README",
  "objective": "The settings page supports dark mode, the sidebar has no lint errors, and the README documents dark mode.",
  "scope_in": [
    "src/pages/Settings.tsx",
    "src/components/Sidebar.tsx",
    "src/styles/theme.css",
    "README.md"
  ],
  "scope_out": ["package.json"],
  "actions": [
    "IMPLEMENT dark mode in src/pages/Settings.tsx using styles in src/styles/theme.css",
    "FIX the lint errors reported for src/components/Sidebar.tsx",
    "ADD a dark mode section to README.md",
    "RUN npm run lint",
    "RUN npm run test"
  ],
  "constraints": [
    "PRESERVE the light theme as the default (the user asked to add dark mode, not replace light mode)",
    "REJECT unrelated formatting changes"
  ],
  "budget": {"max_files_changed": 5, "max_retries": 1},
  "acceptance": [
    "The settings page can switch between light and dark themes",
    "Lint exits 0",
    "RUN: npm run lint -> exit 0",
    "RUN: npm run test -> exit 0"
  ],
  "acceptance_commands": ["npm run lint", "npm run test"],
  "assumptions": [
    "Dark mode is scoped to the settings page"
  ]
}
```

## Why

Three actions in one message are a `standard` builder mission with an explicit file scope, a raised file budget, and both repository commands as acceptance.
