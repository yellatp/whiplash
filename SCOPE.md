# Scope

Every exclusion states a reason. Rules without reasons invite argument.

## v0.1 exclusions that remain

- Extra agent roles beyond investigator, builder and qa. Reason: roles are added only when evals show a task type the builder fails.
- Ministries, councils and chiefs of staff. Reason: multi-agent ceremony is not proven to beat the three-role core.
- A runtime daemon. Reason: the skill layer needs resumability, not a service to operate.
- Memory tiers and lesson promotion. Reason: specs are explicit user-authored inputs, not agent memory.
- Parallel investigators. Reason: consolidation overhead outweighs benefit before evals measure it.
- Cost dashboards and unmeasured estimates. Reason: no measured runs exist, and invented numbers mislead.
- Telemetry and network calls from shipped scripts. Reason: offline use is a feature and auditability requires no hidden egress.
- Publish and push. Reason: release actions stay with the owner.
- Snapshot rollback. Reason: git history and the baseline cover recovery without a second snapshot store.
- Agent spawning in `advise.cjs`. Reason: advice asks the human first and starts nothing.
- Automatic worktree management. Reason: the worktree command stays explicit so the human controls checkouts.
- Unmeasured eval claims. Reason: only measured runs may be reported as results.
- LLM-judged criteria labeled as script-verified. Reason: labels must name the actual source: script, agent or human.
- License-incompatible borrowing. Reason: unlicensed or incompatible code cannot be reused in an MIT repository.
- Scope creep on a request. Reason: scope is a contract checked by `verify.cjs`.

## v0.2 additions now in scope

- Design studios (`design-ui-studio`, `design-flow-studio`, `design-data-studio`) and their JSON specs under `.forge-kit/specs/`. Reason: the user chooses structure and style before code is generated.
- Blueprint viewer (`view-blueprint`) and `scripts/check-blueprint.cjs` gap report. Reason: the whole application is visible across layers before work starts.
- `embed-analytics` with `analytics-spec.schema.json` and validator. Reason: analytics UI and event instrumentation need a tracked plan and consent rules.
- `audit-project` with `findings.schema.json` and `gate.cjs`. Reason: audit findings need a fail-closed gate and independent verification.
- Testing skills (`plan-tests`, `write-tests-first`, `diagnose-bug`, `test-in-browser`). Reason: verification quality depends on test plans, red-before-green evidence and reproducible diagnosis.
- Skill router `choose-skill` and `docs/skill-catalog.md`. Reason: users need one place that maps a situation to the right skill and states why.
- `SPEC_REFS` in directive schema version 2 with a v1 reader. Reason: directives must cite the user's chosen spec fields and reject conflicts.
- Token check `scripts/check-tokens.cjs`. Reason: UI acceptance needs a deterministic comparison of CSS tokens with the UI spec.

## Still out of scope

- A local server or daemon for the studios. Reason: each studio is a single offline HTML file opened directly, so no daemon runs and no network call is needed.
- Generated production code from the studios. Reason: studios produce specs; the builder role turns specs into code.
- Analytics provider SDK integration or network calls. Reason: provider choice and keys belong to the user, and shipped scripts stay offline.
- Uploading specs anywhere. Reason: specs stay local under `.forge-kit/specs/`.
- Automatic accumulation of specs or lessons. Reason: specs are explicit user-authored inputs, not agent memory.
- Lesson promotion or memory tiers for catalog skills. Reason: memory belongs to the excluded roadmap and would require a store this project does not ship.
