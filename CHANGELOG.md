# Changelog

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
