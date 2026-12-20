# 10 — Multi-role sequence (compile the second directive only after the first report)

## Raw input

```text
find out why checkout is slow and fix it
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
    "src/checkout/service.ts",
    "src/checkout/cache.ts",
    "tests/checkout.test.ts"
  ]
}
```

## Step 1 — first compiled directive (investigator only)

```json
{
  "schema_version": 2,
  "directive_id": "20261220-investigate-checkout-slow",
  "title": "Investigate slow checkout",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "investigator",
  "mode": "existing",
  "complexity": "standard",
  "authority": "read_only",
  "raw_intent": "find out why checkout is slow and fix it",
  "objective": "An evidence-backed explanation of why checkout is slow, with no code changes yet.",
  "scope_in": ["src/checkout/**", "tests/checkout.test.ts"],
  "scope_out": ["package.json"],
  "actions": [
    "PROFILE src/checkout/service.ts -> time spent per checkout call",
    "INSPECT src/checkout/cache.ts -> cache hit and miss behavior",
    "IDENTIFY the bottleneck -> ranked findings with file:line evidence or an explicit none-found result",
    "REPORT findings"
  ],
  "constraints": [
    "PRESERVE the working tree (diagnosis comes before the fix)",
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

Stop here. No builder directive is emitted until this one runs and a report
exists.

## Step 2 — investigator report (`.forge-kit/report.json`)

```json
{
  "schema_version": 1,
  "directive_id": "20261220-investigate-checkout-slow",
  "status": "done",
  "files_modified": [],
  "commands_run": [{"cmd": "npm run test", "exit": 0}],
  "findings": [
    "Confirmed: src/checkout/service.ts:42 recomputes all line totals inside the per-item loop; profiler shows 2.1s of 2.4s on a 500-item cart.",
    "Ruled out: cache misses in src/checkout/cache.ts (98% hit rate in the same profile)."
  ],
  "outstanding": []
}
```

## Step 3 — second compiled directive (builder, compiled only now)

```json
{
  "schema_version": 2,
  "directive_id": "20261220-fix-checkout-slow",
  "title": "Remove quadratic total recomputation",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "builder",
  "mode": "existing",
  "complexity": "standard",
  "authority": "scoped_write",
  "raw_intent": "find out why checkout is slow and fix it",
  "objective": "Checkout computes line totals once per cart so a 500-item cart is no longer quadratic.",
  "scope_in": ["src/checkout/service.ts", "tests/checkout.test.ts"],
  "scope_out": ["src/checkout/cache.ts"],
  "actions": [
    "INSPECT src/checkout/service.ts",
    "FIX src/checkout/service.ts -> compute line totals once before the loop",
    "ADD tests/checkout.test.ts -> regression case with 500 items",
    "RUN npm run test"
  ],
  "constraints": [
    "PRESERVE the public calculateTotal signature (callers depend on it)",
    "REJECT cache changes (the report ruled cache misses out)"
  ],
  "budget": {"max_files_changed": 2, "max_retries": 1},
  "acceptance": [
    "The 500-item regression case passes",
    "RUN: npm run test -> exit 0"
  ],
  "acceptance_commands": ["npm run test"],
  "assumptions": [
    "Fix scope is limited to the confirmed bottleneck at src/checkout/service.ts:42"
  ]
}
```

`node scripts/state.cjs new --parent-id 20261220-investigate-checkout-slow ...`
links the builder mission to the investigator mission.

## Why

"Find and fix" is two directives. The second compiles from the first report only
after that report exists; writing it earlier would guess the fix before the
evidence does.
