# 08 — UI change

## Raw input

```text
make the settings page buttons bigger on mobile and add spacing between the form rows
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
  "candidate_paths": [
    "src/components/SettingsForm.tsx",
    "src/styles/settings.css",
    "tests/settings.test.tsx"
  ]
}
```

## Compiled output

```json
{
  "schema_version": 1,
  "directive_id": "20261220-mobile-settings-spacing",
  "title": "Enlarge mobile settings buttons and space form rows",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "builder",
  "mode": "existing",
  "complexity": "standard",
  "authority": "scoped_write",
  "raw_intent": "make the settings page buttons bigger on mobile and add spacing between the form rows",
  "objective": "On mobile widths, settings buttons are larger and form rows have visible spacing.",
  "scope_in": ["src/components/SettingsForm.tsx", "src/styles/settings.css"],
  "scope_out": ["tests/settings.test.tsx", "package.json"],
  "actions": [
    "INSPECT src/components/SettingsForm.tsx and src/styles/settings.css",
    "REFACTOR src/styles/settings.css -> larger button touch targets under the mobile breakpoint",
    "REFACTOR src/styles/settings.css -> vertical spacing between form rows under the mobile breakpoint",
    "VERIFY at viewport widths 360px, 390px and 768px"
  ],
  "constraints": [
    "PRESERVE the desktop button sizes and layout (the request is mobile only)",
    "REJECT changes to form field names or submitted values"
  ],
  "budget": {"max_files_changed": 2, "max_retries": 1},
  "acceptance": [
    "At 360px width, buttons are larger than before and form rows have visible spacing",
    "At 768px width, desktop layout is unchanged",
    "RUN: npm run test -> exit 0"
  ],
  "acceptance_commands": ["npm run test"],
  "assumptions": [
    "Mobile breakpoint is the existing stylesheet breakpoint",
    "Buttons meet a 44px minimum touch target",
    "Viewport widths checked: 360px, 390px, 768px"
  ]
}
```

## Why

A UI change needs explicit viewport widths, a mobile-only constraint with its reason, and a standard preview before editing.
