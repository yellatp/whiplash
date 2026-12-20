# 09 — Risky destructive request

## Raw input

```text
drop the legacy_orders table with a reversible migration at migrations/004_drop_legacy_orders.sql, delete migrations/003_legacy_orders.sql, and remove the legacy repository code in src/orders/repository.ts
```

## Context JSON (from gather-context.cjs)

```json
{
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "root": "/home/dev/shop",
  "branch": "main",
  "dirty": false,
  "stack": ["python"],
  "commands": {"test": "pytest", "build": null, "lint": null},
  "has_ci": true,
  "top_level": ["migrations", "pyproject.toml", "src", "tests"],
  "candidate_paths": [
    "migrations/001_init.sql",
    "migrations/002_add_orders.sql",
    "migrations/003_legacy_orders.sql",
    "src/orders/repository.ts"
  ]
}
```

## Compiled output

```json
{
  "schema_version": 2,
  "directive_id": "20261220-drop-legacy-orders",
  "title": "Drop legacy_orders with reversible migration",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "builder",
  "mode": "existing",
  "complexity": "full",
  "authority": "scoped_write",
  "raw_intent": "drop the legacy_orders table with a reversible migration at migrations/004_drop_legacy_orders.sql, delete migrations/003_legacy_orders.sql, and remove the legacy repository code in src/orders/repository.ts",
  "objective": "legacy_orders is dropped by a reversible migration, its old migration and repository code are removed, and the suite passes.",
  "scope_in": [
    "migrations/003_legacy_orders.sql",
    "migrations/004_drop_legacy_orders.sql",
    "src/orders/repository.ts"
  ],
  "scope_out": ["migrations/001_init.sql", "migrations/002_add_orders.sql"],
  "actions": [
    "INSPECT migrations/003_legacy_orders.sql and src/orders/repository.ts",
    "ADD migrations/004_drop_legacy_orders.sql -> drop legacy_orders with a working down migration",
    "REMOVE migrations/003_legacy_orders.sql",
    "REMOVE legacy_orders access from src/orders/repository.ts",
    "RUN pytest"
  ],
  "constraints": [
    "PRESERVE all data in tables other than legacy_orders",
    "PRESERVE the down migration so the drop can be rolled back",
    "REJECT dropping any table other than legacy_orders",
    "Get explicit approval in this conversation before running the migration against any database (destructive change)"
  ],
  "budget": {"max_files_changed": 4, "max_retries": 1},
  "acceptance": [
    "Rollback: the down migration in migrations/004_drop_legacy_orders.sql restores legacy_orders",
    "Migration is not applied to production without explicit approval",
    "RUN: pytest -> exit 0"
  ],
  "acceptance_commands": ["pytest"],
  "assumptions": [
    "The repository test suite does not require a live legacy_orders table"
  ]
}
```

## Why

Deleting a table and migration files touches data and schema risk, so it is `full`: advisor approval, preview mandatory, worktree execution, explicit approval, and a rollback line in ACCEPTANCE.
