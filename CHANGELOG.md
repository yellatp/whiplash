# Changelog

## Unreleased

### Added

- Name `whiplash` in `project.json`; skills named by outcome; `scripts/rename-project.cjs` with dry-run; old-name test.
- Offline catalog-driven studios for UI, flow and data, built by one deterministic `scripts/build-studio.cjs`; shared shell, core, UI, catalogs and schemas.
- Scripts: `check-tokens.cjs`, `check-blueprint.cjs`, `build-blueprint.cjs`, `validate-analytics-spec.cjs`, `gate.cjs`, `rename-brand.cjs`, `lint-terms.cjs`, `check-scope.cjs`.
- Directive schema at `schema_version: 1` with optional `spec_refs`; gather-context validates specs and adds `specs` to context; lint resolves pointers and treats spec values as grounding.
- `verify.cjs` regression evidence check (test fails at `base_ref`, passes after fix).
- Schemas and fixtures: analytics spec, findings, studio valid/invalid specs, audit valid/invalid findings, blueprint gap pass/fail tests.
- Evals: 34 tasks including 10 UI tasks with a UI spec, routing cases for all 18 skills, fourth arm "structured-imperative with spec"; results not yet run.
- Docs: reference manifest with commits and verified licenses, skill catalog, design vocabulary sources, README, design notes, SCOPE, scope log, glossary.
- Command wrappers for user-invoked skills; CI runs `npm test`, validate-skills, lint-tone, lint-terms, check-scope and the deterministic studio build check.

- Scope alignment: owner SCOPE.md with three added In-scope bullets, scope log hash check, state transitions with retry limit and atomic locked writes, scope amendments enforced by verify.cjs and check-scope.cjs, GLOSSARY.md with lint-terms.cjs and extended lint-tone.cjs commandship checks, schema_version 1 everywhere, out-of-scope catalog skills removed.

### Notes

- Studios are not browser-tested; logic, offline URL scans, deterministic builds and schema validation are tested.
- No telemetry, no network calls from shipped scripts, no publish or push.
