# forge-kit

*Forged in real builds. Lean by design.*

A lean set of agent skills for building, debugging, shipping, and maintaining
apps, focused on execution, verification, and clean context windows. Compile a
messy coding request into a short, imperative, verifiable directive grounded in
repository facts. Preview it. Execute it with the raw request attached. Let
scripts decide whether the work is done.

## Requirements

- Node.js 18 or newer (zero dependencies; nothing to install)
- `git` on PATH
- A host agent that loads Agent Skills (`SKILL.md`) and can run local commands
- Any modern browser for the offline studio HTML files

## Install and first compile (under 10 minutes)

Nothing is published to npm, PyPI or GitHub yet. Clone or copy this repository
into a folder named `forge-kit` in your host's skills location, keeping the
`skills/` layout.

1. Place the repository with its `skills/` folder where your host reads skills.
   Adapter guides: `docs/adapters/claude-code.md`, `codex.md`, `pi.md`,
   `opencode.md`. For Pi, `package.json` declares `pi.extensions` and
   `pi.skills`.
2. Check context inside your project repository:

   ```text
   node <skill-dir>/scripts/gather-context.cjs "fix the checkout total"
   ```

   Expected: JSON with `project_id`, `stack`, `commands`, `specs` and candidate
   paths.
3. In your agent, run setup once, then compile:

   ```text
   /forge-kit:setup-project
   /forge-kit:compile-directive add dark mode to the settings page and fix the sidebar lint errors
   ```

   The agent runs triage, gathers context, compiles one directive, runs
   `lint-directive.cjs`, and shows the preview. Confirm, edit, or reject. Reply
   `go` to execute.
4. Verify:

   ```text
   node <skill-dir>/scripts/verify.cjs --root .
   ```

   Exit 0 means the script checks passed and `.forge-kit/baseline.json` was
   written. No package installation or build step is needed.

Hosts that do not support namespaced commands use the plain skill name, for
example `/compile-directive`.

## Skills

Skill folder names state the outcome. Invocations shown use the brand
namespace where the host supports it.

| Skill | Invocation | Outcome |
|---|---|---|
| `compile-directive` | `/forge-kit:compile-directive` | Compile, lint, preview, execute and verify one directive. |
| `preview-directive` | `/forge-kit:preview-directive` | Compile and show only; never executes. |
| `show-last-directive` | `/forge-kit:show-last-directive` | Reprint `.forge-kit/last-directive.json`. |
| `setup-project` | `/forge-kit:setup-project` | One-time repo setup: ignore `.forge-kit/`, check scripts. |
| `choose-skill` | `/forge-kit:choose-skill` | Map a situation to one skill and state why. |
| `design-ui-studio` | `/forge-kit:design-ui-studio` | Offline UI studio: visual direction, layout, color, type, surface, motion, components; exports `ui-spec.json` and optional `tokens.css`. |
| `design-flow-studio` | `/forge-kit:design-flow-studio` | Offline flow studio with four views; exports `flow-spec.json`. |
| `design-data-studio` | `/forge-kit:design-data-studio` | Offline data studio with seven views and ruled recommendations; exports `data-spec.json`. |
| `view-blueprint` | `/forge-kit:view-blueprint` | Feature-by-layer overview HTML (UI, flow, data, analytics, tests) and gap report. |
| `embed-analytics` | `/forge-kit:embed-analytics` | Vendor-neutral tracking plan and dashboard definitions; exports `analytics-spec.json`. |
| `audit-project` | `/forge-kit:audit-project` | Read-only audits with fail-closed findings gate and baseline. |
| `plan-tests` | model-invoked | Turn acceptance and specs into `test-plan.json` with levels and reasons. |
| `write-tests-first` | model-invoked | Red, green, refactor with verifiable regression evidence. |
| `diagnose-bug` | model-invoked | Reproduce, minimize, hypothesize, instrument, fix, guard. |
| `test-in-browser` | model-invoked | Drive the UI through the harness browser tool only. |
| `clarify-requirements` | `/forge-kit:clarify-requirements` | One-question-at-a-time requirements clarification. |
| `write-adr` | `/forge-kit:write-adr` | Record one architecture decision with options and consequences. |
| `write-handoff` | `/forge-kit:write-handoff` | Short handoff note with state, decisions, open questions, next command. |

`//raw <message>` bypasses compilation, strips the token and one space, and
passes the rest through verbatim. Questions and single named edits pass through
without compilation.

## Design studios and specs

Build and open the offline studios:

```text
node scripts/build-studio.cjs
```

Outputs one self-contained HTML file per studio under `studios/dist/`:
`ui-studio.html`, `flow-studio.html`, `data-studio.html`. Each file makes no
external request: no CDN, web fonts, analytics or URL images. Catalogs live in
`studios/<studio>/catalog/*.json`; adding an option means adding JSON.

Save exported specs as:

```text
.forge-kit/specs/ui-spec.json
.forge-kit/specs/flow-spec.json
.forge-kit/specs/data-spec.json
.forge-kit/specs/analytics-spec.json
```

Then:

- `gather-context.cjs` validates each spec and adds `specs` entries to context
  JSON with path, schema version, SHA-256 and summary.
- `compile-directive.cjs` (through the skill) cites spec fields in `spec_refs`
  (directive schema version 2; version 1 still reads), rejects broken pointers
  with `lint-directive.cjs`, and emits `BLOCKED: CONFLICT` when a request
  contradicts a spec.
- `node scripts/check-tokens.cjs --spec .forge-kit/specs/ui-spec.json --css <file>`
  verifies CSS custom properties match the UI spec tokens.
- `node scripts/check-blueprint.cjs` writes `.forge-kit/blueprint-gaps.json`;
  `node scripts/build-blueprint.cjs` renders `.forge-kit/blueprint.html`.
- `node scripts/validate-analytics-spec.cjs --spec .forge-kit/specs/analytics-spec.json`
  validates the analytics schema and privacy rules.
- `node scripts/gate.cjs --findings <file>` validates audit findings and fails
  closed; `--baseline` records content ids for later audits.

## Scripts

Shipped skill scripts in `skills/compile-directive/scripts/`:
`gather-context.cjs`, `lint-directive.cjs`, `verify.cjs`, `advise.cjs`,
`state.cjs`.

Repo tooling in `scripts/`: `validate-skills.cjs`, `lint-tone.cjs`,
`bump-version.cjs`, `rename-brand.cjs`, `build-studio.cjs`, `check-tokens.cjs`,
`check-blueprint.cjs`, `build-blueprint.cjs`,
`validate-analytics-spec.cjs`, `gate.cjs`.

Every script supports `--help` and exits 0 for it. Run the checks:

```text
npm test
node scripts/validate-skills.cjs
node scripts/lint-tone.cjs
node scripts/build-studio.cjs --check
```

## Implemented in v0.2

- Brand `forge-kit` in `brand.json`; skill folders named by outcome with no
  brand prefix; `scripts/rename-brand.cjs` with dry-run; old-name test.
- All v0.1 compiler pieces renamed: `compile-directive`, `preview-directive`,
  `show-last-directive`, `setup-project`; directive schema version 2 with
  optional `spec_refs` and a v1 reader; `verify.cjs` regression evidence check
  (test fails at `base_ref`, passes after the fix); credential scan; baseline.
- Three offline catalog-driven studios (`ui`, `flow`, `data`) built by one
  deterministic `scripts/build-studio.cjs`, shared shell, shared core modules
  (state, validation, tokens, models, preview, spec) and shared UI. Visual
  tiles, live preview, shuffle, lock, compare, vocabulary panel, copy/download
  export, import, keyboard focus, reduced motion, contrast ratios.
- UI studio covers art direction presets, layout types, layout systems,
  composition, color harmony and semantic roles (light, dark, both, WCAG 2.2
  AA/AAA), typography, borders and shape, elevation, texture, iconography,
  motion and components. `scripts/check-tokens.cjs` checks CSS tokens.
- Flow studio with four views on one state: flow (nodes, labelled edges,
  start/end/error/empty), screens (wireframe block palette), feature map with
  features-by-screens tab, roles. Catalog: blocks, 13 feature examples, roles.
- Data studio with seven views: storage choice, entities editor, ER SVG,
  relations, access patterns, API surface (heuristic), non-functional needs.
  Nine storage tiles; recommendations come from explicit catalog rules with
  rationale and a heuristic label.
- `view-blueprint`: offline feature-by-layer HTML (UI, flow, data, analytics,
  tests) and deterministic gap checks with pass/fail fixtures for every rule:
  feature needing an entity, unused entity, dead-end screen, missing error or
  empty state, analytics unknown screen, analytics unknown entity, unsupported
  schema version.
- `embed-analytics`: questions first, tracking plan, dashboards, placement with
  rationale, privacy flags; `schemas/analytics-spec.schema.json` and
  `scripts/validate-analytics-spec.cjs` with PII and consent rules.
- `audit-project`: five modes plus default guidance mode; read-only; findings
  schema; fail-closed `scripts/gate.cjs`; baseline; offline dependency
  inventory; verifier independence rule.
- Testing skills: `plan-tests`, `write-tests-first`, `diagnose-bug`,
  `test-in-browser`; `verify.cjs` enforces regression red and green evidence.
- `choose-skill` router, `docs/skill-catalog.md` inventory of 116 reference
  skills with scores and reasons, and three catalog-derived skills:
  `clarify-requirements`, `write-adr`, `write-handoff`.
- Evals: 34 tasks (10 UI tasks with a `ui-spec` fixture), routing cases for all
  18 skills, tone fixtures, studio valid/invalid spec fixtures, and a fourth
  arm "structured-imperative with spec" in `evals/run-eval.md`.
- Adapters and docs: Claude Code, Codex, Pi, OpenCode; plugin and marketplace
  manifests; Pi extension; personas; optional prompt hook; CI workflow;
  `docs/design-vocabulary-sources.md`; reference manifest with commits and
  verified licenses.

## Roadmap (not implemented in v0.2)

- Ministries, councils, chiefs of staff, memory tiers, or a runtime daemon.
- Extra agent roles beyond investigator, builder and qa.
- Parallel investigators, multi-repo orchestration, automatic worktree
  management, enforced nesting depth caps in code.
- Cost dashboards and numeric estimates without measured runs.
- Snapshot rollback, versioned templates, an MCP chain runtime.
- Analytics provider SDK integration, network calls or spec upload.
- Automatic accumulation of specs or lessons; specs are explicit user inputs.
- A local server for the studios (they are single offline HTML files).
- Generated production code from the studios; the builder role writes code.
- Publishing to npm, PyPI or GitHub.

## Browser testing status

No browser automation tool was available in the build harness. The studios are
**not browser-tested**: their pure logic is unit tested with `node:test`,
built HTML is checked for external requests and deterministic output, every
catalog option preview renders non-empty markup, and default exports validate
against their schemas. Interactive flows (click-through, keyboard order,
screenshots) were not driven in a real browser. Run `test-in-browser` from a
harness with a browser tool to record that evidence.

## Verification labels

Script-enforced:

- `lint-directive.cjs`: schema (v1 and v2), `schema_version` first, role and
  authority match, fixed verbs, path and command grounding in context/raw/spec
  values, `spec_refs` JSON Pointer resolution, credential patterns.
- `verify.cjs`: directive schema (v1/v2), report schema, matching
  `directive_id`, `status: done`, claimed vs actual files, scope, budget,
  authority, acceptance commands re-run, credential scan, baseline write and
  drift, optional regression red/green evidence.
- `validate-analytics-spec.cjs`: schema plus consent and raw identifier rules.
- `gate.cjs`: findings schema, unique ids, safe relative locations,
  independent verifier label, fail-closed malformed input, baseline content ids.
- `check-tokens.cjs`, `check-blueprint.cjs`, `validate-skills.cjs`,
  `lint-tone.cjs`, deterministic studio builds and offline URL scans.

Human-confirmed: preview approval, advise approval, studio choices, spec
conflicts and UI judgment.

Agent/LLM judgment, labeled as such and never described as independent script
verification: root-cause quality, aesthetic fit, severity and impact, test-plan
levels, whether a feature needs an entity. For full missions, verifier
independence is a workflow rule; where no second agent exists, `verify.cjs` is
the only completion authority (`docs/DELEGATION.md`).

## Evaluation

- `evals/tasks.jsonl`: 34 tasks, including 10 UI tasks with a UI spec fixture.
- `evals/routing/`: trigger and non-trigger cases for all 18 skills.
- `evals/tone/`: soft, hard and rude calibration fixtures.
- `evals/studio-specs/`: valid and invalid spec fixtures for ui, flow, data and
  analytics.
- `evals/audit/`: valid and invalid findings fixtures.
- `evals/run-eval.md`: arms A raw, B structured-polite, C
  structured-imperative and D structured-imperative with spec (UI tasks only).

**Status: not yet run.** No measured results exist. The results table is empty
on purpose and no benchmark number is claimed.

## Reference projects

Ideas and vocabulary only were adapted; no code, prose, or telemetry was copied
and nothing under `./references/` is imported or executed. `docs/reference-manifest.json`
records commits and verified licenses; `NOTICE.md` lists every borrowed idea;
`docs/reference-notes.md` cites files read; `docs/skill-catalog.md` scores every
candidate skill.

- [agent-skills](https://github.com/addyosmani/agent-skills) (MIT) — anatomy,
  rationalization tables, routing eval shape, persona rule; `interview-me` →
  `clarify-requirements`; `documentation-and-adrs` → `write-adr`.
- [superpowers](https://github.com/obra/superpowers) (MIT) — verification
  evidence, skill testing, Pi manifest and extension shape.
- [mattpocock-skills](https://github.com/mattpocock/skills) (MIT) — invocation
  split, glossary/scope, setup skill; `handoff` → `write-handoff`.
- [cloudflare-security-audit](https://github.com/cloudflare/security-audit-skill) (MIT) —
  zero-dependency `.cjs` validators, fail-closed gate, verifier independence,
  baseline, advise-before-spawn.
- [anthropics-skills](https://github.com/anthropics/skills) (Apache-2.0 in
  `skills/skill-creator`; no top-level LICENSE; `doc-coauthoring` has none) —
  two-field frontmatter and progressive disclosure.
- [cue-skills](https://github.com/luvdtu/cue-skills) (MIT) — preview and last
  flow, verbatim preservation.
- [prompt-preflight](https://github.com/AnotherSamWithADream/prompt-preflight) (MIT) —
  `//raw` bypass, coding defaults, token faithfulness.
- [prompt-forge](https://github.com/hyuce/prompt-forge) (MIT) — post-rewrite
  intent and no-invention checks.
- [prompt-improver](https://github.com/owenob1/prompt-improver) (MIT) — skill
  packaging and assumptions contract.
- [specd](https://github.com/specd-sdd/specd) (MIT) — computed, delivered context.
- [specdd](https://github.com/specdd/specdd) (Apache-2.0) — ceremony scales with
  task size.
- [spec-kit](https://github.com/github/spec-kit) (MIT) — gated phases and bounded
  clarification.
- [claude-prompts-mcp](https://github.com/minipuft/claude-prompts-mcp) (MIT) —
  output-bound gates and retry budgets.
- [pi-subagents](https://github.com/tintinweb/pi-subagents) (MIT) — agent files
  and depth-cap concept.
- [agents-concerto](https://github.com/moruno21/agents-concerto) — no license
  file found; observed only, nothing borrowed.

Design vocabulary follows primary sources listed in
`docs/design-vocabulary-sources.md`: WCAG 2.2, W3C Design Tokens format and
MDN. No source text is copied.

## Naming

Brand availability checks on 2026-12-20: npm `forge-kit` available, PyPI
`forge-kit` available, GitHub user `forge-kit` taken, repo `forge-kit/forge-kit`
available. Details are in `docs/naming.md`. The retired v0.1 names are recorded
only in `CHANGELOG.md` and `docs/rename-inventory.md`.

## Repository layout

```text
skills/                  18 skills (compile-directive core plus wrappers, studios,
                         testing, audit, analytics, blueprint, router, catalog extras)
agents/                  optional personas: reviewer, verifier
commands/                slash-command wrappers for user-invoked skills
hooks/                   optional prompt-submit hint helper
studios/                 shared shell/core/ui, ui/flow/data catalogs and schemas, dist HTML
schemas/                 analytics-spec.schema.json, findings.schema.json
scripts/                 build-studio, check-tokens, check-blueprint, build-blueprint,
                         validate-analytics-spec, gate, validate-skills, lint-tone,
                         bump-version, rename-brand
evals/                   routing, tone, studio-specs, audit, tasks.jsonl, run-eval.md
tests/                   node:test unit tests for every script and package invariants
docs/                    design, reference-manifest/notes, naming, skill-anatomy,
                         skill-catalog, DELEGATION, design-vocabulary-sources, adapters
.github/workflows/ci.yml tests, validate-skills, lint-tone
brand.json  package.json  LICENSE (MIT)  NOTICE.md  CHANGELOG.md  README.md
AGENTS.md  CLAUDE.md  SCOPE.md  GLOSSARY.md  CONTRIBUTING.md  .gitattributes  .gitignore
```

## License

MIT. See `LICENSE`.
