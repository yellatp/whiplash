# Directive contract

One output format, stored as JSON in `.forge-kit/directive.json` and validated
against `directive.schema.json`. `schema_version` is the first field. Every
field is required. Paths and commands come from the context JSON or the raw
user text; anything else is an assumption or `BLOCKED`.

## JSON shape

```json
{
  "schema_version": 2,
  "directive_id": "20261220-fix-checkout-total",
  "title": "Fix checkout total rounding",
  "project_id": "3f9c2a1b7d4e5f60718293a4b5c6d7e8f9012345",
  "role": "builder",
  "mode": "existing",
  "complexity": "standard",
  "authority": "scoped_write",
  "raw_intent": "verbatim user message",
  "objective": "Checkout totals match the sum of line items to the cent.",
  "scope_in": ["src/checkout/**", "tests/checkout.test.ts"],
  "scope_out": ["src/checkout/coupon.ts"],
  "actions": [
    "INSPECT src/checkout/total.ts",
    "FIX src/checkout/total.ts -> totals rounded per line item then summed",
    "ADD tests/checkout.test.ts -> regression test",
    "RUN npm run test"
  ],
  "constraints": [
    "PRESERVE the public signature of calculateTotal (existing callers depend on it)",
    "REJECT coupon logic changes"
  ],
  "budget": {"max_files_changed": 3, "max_retries": 1},
  "acceptance": [
    "calculateTotal([0.1, 0.2]) returns 0.3",
    "RUN: npm run test -> exit 0"
  ],
  "acceptance_commands": ["npm run test"],
  "spec_refs": ["ui-spec#/tokens/color/primary"],
  "assumptions": []
}
```

## Field rules

- `schema_version`: `2` for this format. Version 1 directives remain readable
  against `directive.v1.schema.json`.
- `directive_id`: unique slug, normally `<date>-<short-title>`.
- `role`: `investigator`, `builder` or `qa`. Authority follows the role:
  investigator is `read_only`, builder is `scoped_write`, qa is `test_only`.
- `mode`: `existing` for a repository, `clean-slate` for a new project.
- `complexity`: `fast` for one named edit in one named file, `standard` for
  multi-action work, `full` for schema, auth, payments, infra, data deletion or
  multi-subsystem work. `full` runs `advise.cjs`, requires preview and uses a
  git worktree.
- `raw_intent`: the user's message verbatim. Keep it attached to every executor
  call; follow it when it conflicts with the directive.
- `scope_in` / `scope_out`: path patterns. Every changed file matches
  `scope_in` and none matches `scope_out`.
- `actions`: ordered steps. Each starts with a verb from the fixed list:
  `INSPECT TRACE PROFILE IDENTIFY REPRODUCE FIX IMPLEMENT REFACTOR ADD REMOVE
  PRESERVE REJECT VERIFY RUN REPORT`.
- `constraints`: `PRESERVE <thing> (<reason>)` or `REJECT <behavior>`. State the
  reason in one clause when it is not obvious. Write plain imperatives; keep
  verbs capitalized and prose in sentence case.
- `budget.max_files_changed`: non-negative integer. `budget.max_retries`: 1.
- `acceptance`: binary criteria. Every `RUN: <command> -> exit 0` line repeats
  its exact command in `acceptance_commands`, which `verify.cjs` executes.
- `spec_refs` (SPEC_REFS): optional JSON Pointers into saved specs, for
  example `ui-spec#/tokens/color/primary`. `lint-directive.cjs` fails when a
  pointer does not resolve; spec values count as a grounding source.
- `assumptions`: inferred items for the human to correct; use `[]` when empty.
- Secrets: reference environment variable names only (for example `$API_KEY`).
  Literal credentials are rejected by `lint-directive.cjs`.

## Preview rendering

Render this Markdown from the JSON and show it to the human:

```markdown
DIRECTIVE: <title>
PROJECT: <project_id>
ROLE: <role> | MODE: <mode> | COMPLEXITY: <complexity> | AUTHORITY: <authority>

RAW_INTENT: "<raw_intent>"
SPEC_REFS: <spec_refs joined by ", ">   (omit when empty)

OBJECTIVE:
<objective>

SCOPE:
  IN:  <scope_in joined by ", ">
  OUT: <scope_out joined by ", ">

ACTIONS:
1. <action 1>
2. <action 2>

CONSTRAINTS:
- <constraint 1>

BUDGET:
  max_files_changed: <n>
  max_retries: 1

ACCEPTANCE:
- <acceptance item>
- RUN: <command> -> exit 0

ASSUMPTIONS:            (omit when empty)
- <assumption>
```

End every `standard` and `full` preview with exactly:
`Reply "go" to execute, or edit/reject.`

## Non-directive outcomes

- `BLOCKED: MISSING <field>. <what to supply>.` Stop and return this line when
  a required field cannot be filled from the user's words or the context JSON.
- One clarifying question: ask only when the request has two incompatible
  readings. Compile after the answer.
- `BLOCKED: CONFLICT <spec field> vs <request>. Confirm which governs.` stops the
  compile when the request contradicts a saved spec.
