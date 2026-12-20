# 07 — Performance investigation

## Raw input

```text
why is /api/search slow? find out before changing anything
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
  "top_level": ["package.json", "benchmarks", "src"],
  "candidate_paths": [
    "src/api/search.ts",
    "src/db/queries.ts",
    "src/cache/index.ts"
  ]
}
```

## Compiled output

```json
{
  "schema_version": 1,
  "directive_id": "20261220-profile-api-search",
  "title": "Diagnose slow /api/search",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "investigator",
  "mode": "existing",
  "complexity": "standard",
  "authority": "read_only",
  "raw_intent": "why is /api/search slow? find out before changing anything",
  "objective": "A ranked, evidence-backed explanation of why /api/search is slow, with no code changes.",
  "scope_in": ["src/api/**", "src/db/**", "src/cache/**"],
  "scope_out": ["package.json", "benchmarks"],
  "actions": [
    "PROFILE src/api/search.ts -> timing per request stage",
    "TRACE src/db/queries.ts -> slow query evidence",
    "INSPECT src/cache/index.ts -> cache hit and miss behavior",
    "IDENTIFY the root cause -> ranked findings with file:line evidence or an explicit none-found result",
    "REPORT findings"
  ],
  "constraints": [
    "PRESERVE the working tree (the user asked to find out before changing anything)",
    "REJECT any source edit"
  ],
  "budget": {"max_files_changed": 0, "max_retries": 1},
  "acceptance": [
    "Report ranks confirmed findings with evidence, separate from hypotheses, or states none was found and what was ruled out",
    "git status shows no changes outside .forge-kit/"
  ],
  "acceptance_commands": [],
  "assumptions": []
}
```

## Why

The user asked why and said not to change anything, so this is a read-only investigator directive; any fix is compiled later from the report, not up front.
