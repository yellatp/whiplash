# Changelog

## 0.2.0 - 2026-12-20

### Added

- Brand `forge-kit` in `brand.json`; skills renamed to outcome names; `scripts/rename-brand.cjs` with dry-run; old-name test.
- Offline catalog-driven studios for UI, flow and data, built by one deterministic `scripts/build-studio.cjs`; shared shell, core, UI, catalogs and schemas.
- Skills: `design-ui-studio`, `design-flow-studio`, `design-data-studio`, `view-blueprint`, `embed-analytics`, `audit-project`, `plan-tests`, `write-tests-first`, `diagnose-bug`, `test-in-browser`, `choose-skill`.
- Catalog-derived skills: `clarify-requirements`, `write-adr`, `write-handoff`; `docs/skill-catalog.md` with 116 candidates scored and reasoned.
- Scripts: `check-tokens.cjs`, `check-blueprint.cjs`, `build-blueprint.cjs`, `validate-analytics-spec.cjs`, `gate.cjs`, `rename-brand.cjs`.
- Directive schema version 2 with optional `spec_refs`; v1 reader kept; gather-context validates specs and adds `specs` to context; lint resolves pointers and treats spec values as grounding.
- `verify.cjs` regression evidence check (test fails at `base_ref`, passes after fix).
- Schemas and fixtures: analytics spec, findings, studio valid/invalid specs, audit valid/invalid findings, blueprint gap pass/fail tests.
- Evals: 34 tasks including 10 UI tasks with a UI spec, routing cases for all 18 skills, fourth arm "structured-imperative with spec"; results not yet run.
- Docs: reference manifest with commits and verified licenses, skill catalog, design vocabulary sources, updated README, design notes, SCOPE, naming, glossary.
- Command wrappers for new user-invoked skills; CI remains `npm test`, validate-skills, lint-tone.

### Notes

- Studios are not browser-tested (no browser tool in the build harness); logic, offline URL scans, deterministic builds and schema validation are tested.
- No telemetry, no network calls from shipped scripts, no publish or push.

## 0.1.0 — 2026-12-20

### Added

- Core skill `skills/edict-skill/`: triage, `//raw` bypass, compile, lint,
  preview, execute with RAW_INTENT, verify, retry once.
- Three roles: investigator, builder, qa; depth cap 2; roles never invoke roles.
- Schemas: `directive.schema.json`, `report.schema.json` and human contracts.
- Nine before/after examples plus a multi-role sequence example.
- References: tone doctrine, anti-rationalization table (14 rows), definition
  of done, injection and secrets.
- Zero-dependency Node 18+ scripts: `gather-context.cjs`, `lint-directive.cjs`,
  `verify.cjs` (baseline, credential scan), `advise.cjs`, `state.cjs`.
- User-invoked skills and commands: `/edict-skill`, `/edict-skill-preview`,
  `/edict-skill-last`, `/edict-skill-setup`.
- Repo tooling: `validate-skills.cjs`, `lint-tone.cjs`, `bump-version.cjs`.
- Optional personas `reviewer` and `verifier`; optional prompt hook helper.
- Adapters: Claude Code, Codex, Pi, OpenCode; plugin manifests and CI workflow.
- Evals: 24 tasks, 24 routing cases, tone fixtures, three-arm guide.
- Documentation: design notes, naming decision, reference notes, glossary,
  scope, delegation, skill anatomy and contributing guide.

### Notes

- Eval results are not yet run. The results table is empty on purpose.
- No telemetry, no network calls from shipped scripts, no publishing.
