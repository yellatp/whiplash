# 01 — Vague bugfix

## Raw input

```text
checkout total is wrong sometimes, fix it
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
    "src/checkout/total.ts",
    "src/checkout/cart.ts",
    "src/checkout/coupon.ts",
    "tests/checkout.test.ts"
  ]
}
```

## Compiled output

```json
{
  "schema_version": 2,
  "directive_id": "20261220-fix-checkout-total",
  "title": "Fix intermittent wrong checkout total",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "builder",
  "mode": "existing",
  "complexity": "standard",
  "authority": "scoped_write",
  "raw_intent": "checkout total is wrong sometimes, fix it",
  "objective": "Checkout totals are correct for the cases covered by a regression test.",
  "scope_in": ["src/checkout/**", "tests/checkout.test.ts"],
  "scope_out": ["src/checkout/coupon.ts"],
  "actions": [
    "INSPECT src/checkout/total.ts and src/checkout/cart.ts",
    "REPRODUCE the wrong total with a failing case in tests/checkout.test.ts",
    "FIX src/checkout/total.ts",
    "RUN npm run test"
  ],
  "constraints": [
    "PRESERVE the existing calculateTotal signature (callers and tests depend on it)",
    "REJECT changes to coupon logic in src/checkout/coupon.ts"
  ],
  "budget": {"max_files_changed": 2, "max_retries": 1},
  "acceptance": [
    "The regression test fails before the fix and passes after it",
    "RUN: npm run test -> exit 0"
  ],
  "acceptance_commands": ["npm run test"],
  "assumptions": [
    "The defect is in src/checkout/total.ts, selected from candidate_paths",
    "Coupon calculation is not part of the bug"
  ]
}
```

## Why

A vague symptom with two candidate files needs a standard builder directive, and the guessed location and exclusion are flagged as assumptions for the human to correct.
