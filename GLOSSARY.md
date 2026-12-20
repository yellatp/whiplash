# Glossary

## directive

One compiled work order stored as JSON in `.forge-kit/directive.json` and
validated against `directive.schema.json`. It carries raw intent, role, scope,
actions, constraints, budget, acceptance and assumptions.

## role

One of three capability profiles: `investigator` (read-only), `builder`
(scoped write), `qa` (test-only). Roles are model-invoked files under
`skills/compile-directive/roles/`; a role never invokes another role.

## gate

A checkpoint that blocks progress until it passes. Script gates exit 0 or 1:
lint, verify, validate-skills, lint-tone. Human gates are preview approval and
advise approval. Avoid: "check" when the step has no pass/fail rule.

## scope

`scope_in` lists path patterns the executor may change; `scope_out` lists
patterns it must leave alone. Scope is enforced by `verify.cjs`.

## budget

`max_files_changed` and `max_retries: 1`. The verifier fails when changed files
exceed the budget; the executor stops after one failed retry.

## acceptance

Binary criteria that define done. `acceptance_commands` lists exact commands
from the context JSON that `verify.cjs` re-runs. Avoid: "definition of done"
for per-directive acceptance; that term belongs to the standing checklist in
`skills/compile-directive/references/definition-of-done.md`.

## RAW_INTENT

The user's verbatim message, stored as `raw_intent` and passed to the executor
with the directive. On conflict, the executor follows RAW_INTENT and reports
the conflict.

## preview

The Markdown rendering of a directive shown to the human. `standard` and
`full` wait for `go` or an explicitly edited approval; `fast` skips preview.

## raw bypass

A message starting with `//raw`. The token and one following space are
stripped and the remainder passes through verbatim without compilation.

## baseline

`.forge-kit/baseline.json`, written by a passing `verify.cjs` run with the
changed files and SHA-256 content ids. Later runs for the same directive fail
on drift unless `--update-baseline` is passed.

## advise

`advise.cjs` prints the plan, agent count, estimate and questions before a
mission starts. It starts nothing; time and cost read `not measured` until real
runs exist.

## mission

One row in `~/.forge-kit/state.json` with id, project id, raw intent, status,
paths and optional parent id linking investigator to builder.

## spec

A JSON design export under `.forge-kit/specs/`: `ui-spec.json`,
`flow-spec.json`, `data-spec.json`, `analytics-spec.json` or optional
`test-plan.json`. Specs are explicit user-authored inputs, never agent memory.

## studio

One offline HTML file built from `studios/shared` plus a studio catalog and
schema. It exports a spec and generates no production code.

## heuristic

A derived recommendation or API surface that comes from a catalog rule or a
simple mapping rather than a measured guarantee. Heuristics carry a rule id, a
rationale and a `heuristic: true` label for the human to confirm.

## blueprint

The offline overview HTML and gap report built from any subset of specs by
`scripts/build-blueprint.cjs` and `scripts/check-blueprint.cjs`. Gaps are
reported, never auto-fixed.

## catalog skill

A skill selected from `docs/skill-catalog.md` after scoring every reference
skill on fit, size, license and coverage. The catalog adds three:
`clarify-requirements`, `write-adr` and `write-handoff`.
