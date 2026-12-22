# Design and recorded assumptions

This file records how whiplash works and every decision made where the
prompt, the build guide or the references left something open.

## Identity and inspiration

Whiplash is a prompt-rewriting middleware layer for AI-powered IDEs: it turns a
casual, hesitant, or request-style prompt into a blunt, high-pressure imperative
command before it reaches the coding agent. Politeness and soft phrasing
("can you", "maybe try") invite hedging and token waste; forceful commands push
the agent into immediate, decisive execution. The command rephaser is paired
with prebuilt app-building skills (scaffolding, feature work, debugging,
testing, deployment/ops) that give the IDE repeatable playbooks to execute
under those strict commands.

The project name and the header image (`assets/whiplash.png`) are an homage to
the 2014 film *Whiplash*: its demand for precision under pressure is the visual
and tonal inspiration for the compiler. The image is used as an identity asset
only; no text or code from the film is reproduced.

## Pipeline

```text
//raw bypass
  -> triage (question, single named edit, multi-action or risky)
  -> gather-context.cjs (facts JSON plus validated specs)
  -> compile (host agent reads SKILL.md + role + schema + studio examples)
  -> lint-directive.cjs (schema v1/v2, grounding including spec values,
     SPEC_REFS pointers, secrets)
  -> advise.cjs for full (plan, agent count, not-measured estimate, questions)
  -> preview for standard/full (human go or edited approval)
  -> execute (directive JSON + RAW_INTENT + context facts)
  -> verify.cjs (directive/report schema, git diff, scope, budget, authority,
     acceptance commands, credentials, baseline, optional regression evidence)
  -> retry once, then stop and report
```

Scripts are Node 18+ zero-dependency `.cjs` files across Windows, macOS and
Linux. Paths use path.join/path.resolve; no shipped script depends on bash.

## Project and skill naming

- `project.json`: name `whiplash`, tagline "Harsh commands. Decisive execution.", `specs_dir: .whiplash/specs`, `state_dir: .whiplash`.
- Availability: npm and PyPI available; GitHub user `whiplash` taken; repo
  `whiplash/whiplash` available. Nothing was registered or published.
- Skill folders describe outcomes: `compile-directive`, `preview-directive`,
  `show-last-directive`, `setup-project`, plus the other skills. No name
  prefix and no -skill suffix.
- The name appears in manifests, README, command namespace
  (`/whiplash:<skill>` where the host supports namespacing) and `project.json`.
- `scripts/rename-project.cjs` read `project.json` and rewrote legacy tokens in
  content and paths with `--dry-run` support. It skips `./references/`, `.git/`,
  `CHANGELOG.md` and `docs/rename-inventory.md`.
- Old-name test exception: `CHANGELOG.md` (history) and
  `docs/rename-inventory.md` (the required old-name inventory) keep old tokens.
  Every other file is clean. This is a small deviation from the literal
  "outside references and CHANGELOG" wording because the prompt also requires
  the inventory file to list old names.

## Invocation model

- User-invoked (frontmatter `disable-model-invocation: true`): compile-directive,
  preview-directive, show-last-directive, setup-project, choose-skill,
  design-ui-studio, design-flow-studio, design-data-studio, view-blueprint,
- Model-invoked (flag omitted): plan-tests, write-tests-first, diagnose-bug,
  test-in-browser, plus role files, references, scripts and personas.
- A user-invoked skill never invokes another user-invoked skill. Roles never
  invoke roles; personas never invoke personas. Depth cap 2 is a rule, not
  enforced by code.
- `//raw` strips the token and one following space and passes the remainder
  through verbatim.

## Studio architecture

- One build script `scripts/build-studio.cjs` inlines `studios/shared/shell.html`,
  sorted `shared/core/*.js`, sorted `shared/ui/*.js`, merged `catalog/*.json`
  and the studio JSON Schema into one HTML file per studio under
  `studios/dist/`. Determinism: sorted inputs, no timestamps or absolute paths,
  injected JSON; `--check` fails on drift.
- Shared core modules are UMD-style so `node:test` can require them and the
  browser build can inline them into window.WH:
  - `validate.js`: bounded JSON Schema subset; fails closed on unsupported
    keywords.
  - `state.js`: catalog-driven state, presets (option.sets), lock and shuffle.
  - `tokens.js`: palette, spacing, radius, elevation, motion tokens; WCAG 2.2
    relative luminance and contrast ratio; CSS custom property conversion and
    checking.
  - `models.js`: flow model, feature-screen matrix, storage recommendation from
    catalog rules, API surface derivation, ER layout.
  - `preview.js`: renderable tile previews for every catalog preview type.
  - `spec.js`: builds `ui-spec`, `flow-spec`, `data-spec` exports.
- Shared UI builds itself from the catalog: visual tiles, hover/focus plain
  language definitions, vocabulary panel, live preview, shuffle, lock, compare,
  copy/download JSON, copy/download `tokens.css`, visible selectable textarea
  fallback, import, keyboard focus, reduced-motion CSS, theme toggle, and
  studio-specific views.
- No external request: no CDN, web fonts, URL images, fetch, XHR or analytics.
- Browser testing: **not browser-tested**. No browser tool existed in this
  harness. Tests cover pure logic, deterministic builds, offline URL scan,
  preview renderability, schema validation and view labels. Interactive
  behavior was not driven in a browser; do not claim otherwise.
- Assumption: UI "grain and texture" is represented by token metadata and
  preview tiles, not by generated noise images (which would require assets or
  canvas code beyond a lean studio).
- Assumption: catalog dimensions for UI follow section 5 as twelve files;
  sub-choices such as typography ratio, color harmony and contrast are encoded
  as options, tags and token data within those files.

## Specs and schemas

- Studio specs live in `.whiplash/specs/`: `ui-spec.json`, `flow-spec.json`,
  `data-spec.json`, `analytics-spec.json`. All specs use `schema_version: 1`.
- UI/flow/data schemas live under `studios/<studio>/schema/`; analytics and
  findings schemas live at `schemas/`. `gather-context.cjs` checks studio
  schema paths first, then `schemas/`.
- Valid/invalid fixtures live in evals/studio-specs/{ui,flow,data,analytics}/.
- `scripts/check-tokens.cjs` requires the spec tokens object and a CSS file;
  missing or mismatched custom properties fail with exit 1.
- `scripts/check-blueprint.cjs` writes `blueprint-gaps.json` (default
  `.whiplash/blueprint-gaps.json`) and never edits specs. Gap rules:
  feature needs entity, entity unused by screen, dead-end screen, missing error
  or empty state, analytics unknown screen, analytics unknown entity,
  unsupported schema version, unreadable spec. Feature/entity matching is a
  documented heuristic over feature ids, labels, screens and entity names.
- `scripts/build-blueprint.cjs` renders the offline feature-by-layer HTML with
  columns UI, flow, data, analytics, tests. The tests column reads optional
  `test-plan.json` `items[].covers`.

## Compiler integration

- `gather-context.cjs` always adds `specs: {ui, flow, data, analytics}`; each
  entry is `null` or {path, schema_version, sha256, summary, valid, errors?}.
  Path is relative to the repository root.
- Directive schema uses `schema_version: 1` first. Optional
  `spec_refs` (called SPEC_REFS in prose) holds JSON Pointers in the form
  `<spec>#<pointer>`, for example `ui-spec#/tokens/color/primary`. Aliases
  accept `ui`, `ui-spec`, `ui-spec.json` (same for flow, data, analytics).
- `lint-directive.cjs` loads `directive.schema.json`, requires `schema_version: 1`, resolves
  every `spec_refs` pointer (RFC 6901 unescaping), fails on broken pointers or
  missing specs, and includes loaded spec documents in the grounding haystack so
  spec values count as a source for paths and commands.
- Directives with any other `schema_version` fail. Report schema also uses
  `schema_version: 1`.
- Builder role cites relevant spec fields in ACTIONS and `spec_refs`, does not
  contradict a spec, emits `BLOCKED: CONFLICT <spec field> vs <request>. Confirm
  which governs.` on conflict, and includes
  `node scripts/check-tokens.cjs --spec .whiplash/specs/ui-spec.json --css <css-file>`
  in UI acceptance when a UI spec and CSS token file exist.
- Assumption: conflict detection is a compiler rule in SKILL.md/builder.md, not
  an automatic script check; `lint-directive.cjs` checks pointer validity, not
  semantic contradiction.

## Analytics

- `schemas/analytics-spec.schema.json` requires `vendor_neutral: true`, one or
  more product questions before events, an events array, dashboards, placement
  with rationale, and privacy flags.
- `scripts/validate-analytics-spec.cjs` adds privacy rules: PII events or
  properties require `consent_required: true`; raw identifier property names
  must be PII-flagged; consent-required events need `consent_gating: true`.
  No provider SDK or network call ships.

## Audit

- `schemas/findings.schema.json`: findings have id, severity, location,
  evidence, impact, fix, verdict (unverified/verified/refuted), source
  (script/agent/human), optional verified_by.
- `scripts/gate.cjs` fails closed on missing, malformed or invalid files,
  rejects duplicate ids and unsafe locations, and requires a verified finding to
  name a verifier that is not the agent finder. With `--baseline` it records
  SHA-256 ids for referenced and `--audited-file` paths and reports unchanged
  files for later audits.
- `advise.cjs` remains the pre-spawn advisor and reports time and cost as
  `not measured`; it starts nothing.
- Dependency auditing is offline instructions in the skill: list locked versions
  and give the user the exact ecosystem command. No network calls ship.

## Testing skills and regression evidence

- `plan-tests` writes `.whiplash/specs/test-plan.json` (read by the blueprint
  viewer's Tests column).
- `verify.cjs` optional report.regression = {test_cmd, base_ref, test_path?}:
  creates a temporary git worktree at `base_ref`, copies `test_path` in, runs
  `test_cmd` and requires non-zero, removes the worktree, then runs `test_cmd`
  in the working tree and requires exit 0. `test-in-browser` stops without a
  harness browser tool and claims no browser verification.

## Catalog and extra skills

- `docs/skill-catalog.md` inventories every `SKILL.md` found in the 15
  reference repos (116 rows), scoring fit, size (<=200 lines), license and
  coverage, with build/skip reason per candidate. No catalog extra skills are
  shipped; the owner SCOPE.md names the in-scope skills. Reference repos with no `skills/` folder (prompt-preflight, specdd,
  claude-prompts-mcp) are noted in the catalog.
- `choose-skill` lists all 15 skills and routes without invoking another
  user-invoked skill.

## References

- `docs/reference-manifest.json` records name, url, commit_sha, license_spdx,
  license_file_path, cloned_at (verification timestamp for the refreshed
  shallow clones) and borrow_allowed for all 15 repos.
- Licenses re-verified: 12 MIT; specdd Apache-2.0; anthropics-skills has no
  top-level LICENSE, 18 skill folders Apache-2.0 including skill-creator,
  doc-coauthoring and spec/ and template/ unlicensed (not borrowed);
  agents-concerto has no license (observed only, borrow_allowed false).
- Primary sources for design vocabulary are cited in
  `docs/design-vocabulary-sources.md`: WCAG 2.2, W3C Design Tokens format, MDN.
  No text copied.

## Evals and honesty

- `evals/tasks.jsonl`: 34 representative tasks (24 general + 10 UI tasks with a
  `ui_spec` fixture), authored for this repo; not personal history data.
- `evals/routing/`: one file per skill with five or more trigger and five or
  more non-trigger cases; core compile-directive keeps 12+12.
- `evals/tone/`: soft fails, rude fails, hard passes via `lint-tone.cjs`.
- `evals/run-eval.md`: arms A raw, B structured-polite, C
  structured-imperative, D structured-imperative with spec (UI tasks). Results
  are empty and marked "not yet run". No measured results are claimed anywhere.
- Findings/results labels: `script`, `agent`, `human` as in findings schema and
  DELEGATION.md.

## Deviations from the prompt and guide

- Old-name test allows `docs/rename-inventory.md` in addition to CHANGELOG.md
  because the prompt requires the inventory to list old names.
- Analytics schema and validator live at root `schemas/` and `scripts/`
  (matching the literal paths in the prompt) rather than inside the skill
  folder; gather-context checks both locations.
- `spec_refs` is lowercase snake_case in directive JSON to match existing field
  names; the prompt calls it SPEC_REFS in prose. Docs use both forms.
- State store remains a zero-dependency JSON file (~/.whiplash/state.json)
  rather than SQLite, because Node 18 has no built-in SQLite and shipped scripts stay zero-dependency.
- Conflict blocking and browser checks are workflow/agent rules; no script
  attempts semantic spec contradiction detection or bundled browser automation.
- Pi extension and Codex/OpenCode manifests follow fields read from references
  and remain untested in live hosts where noted in Open Questions.
- No browser tool existed, so studios are not browser-tested.

## Open questions

- Confirm Pi runtime behavior of `.pi/extensions/whiplash.ts` and Codex
  optional manifest fields against installed host versions.
- Confirm OpenCode skills discovery path.
- Confirm host-specific hook JSON contract before wiring
  `hooks/user-prompt-submit.cjs`.
- Decide whether conflict detection should become a static comparison between
  request text and spec fields beyond the compiler rule.
- Whether UI spec `tokens` should follow the W3C Design Tokens format directly
  or stay the current CSS-oriented shape; check-tokens depends on the current
  shape.
- Eval results for arms A-D and routing behavior remain unmeasured.
- Nothing registered or published on npm, PyPI or GitHub.

## Alignment pass

- `SCOPE.md` is the owner text with the three added In-scope bullets (repo facts,
  mission state and scope, repository honesty). `docs/scope-log.md` records the
  approval and the SHA-256 hash; `scripts/check-scope.cjs` checks headings,
  reasons, In-scope name resolution, skill and script coverage, lint-terms and
  the logged hash.
- Legacy vocabulary and release labels are purged. Every schema, directive,
  report and spec uses `schema_version: 1`; the older schema reader, its schema
  file and its tests are removed.
- `GLOSSARY.md` carries the Terms, Command verbs and Banned terms tables.
  `scripts/lint-terms.cjs` reads the banned terms from that table and checks
  backticked token resolution and glossary integrity.
- Commandship rewrite: every SKILL.md opens with an order, Process steps start
  with a capitalized glossary verb, roles and agents use the same register, and
  refusals use the documented formats. `scripts/lint-tone.cjs` enforces process
  verbs, hedge removal, the 7 hard-rule limit, capitalized emphasis and refusal
  formats.
- `state.cjs` stores scope, budget, scope amendments and history. Legal
  transitions: compiled to approved or blocked; approved to running or blocked;
  running to verified, failed or blocked; failed to running only while retries
  remain, or blocked; blocked to compiled; verified terminal. Writes are atomic
  with a lock file; a corrupt record fails with a message. Commands: new, show,
  list, set-status, resume, propose-scope, approve-scope, reject-scope.
- `verify.cjs` computes effective scope from directive scope plus approved
  amendments, fails on pending amendments and out-of-scope files with the
  documented refusal formats, reports used amendments and writes
  `verify-result.json` beside the directive. `state.cjs` accepts verified only
  with a passing result for that mission and records the result path.
- Three catalog-derived skills from the earlier catalog pass were removed because
  the owner SCOPE.md does not name them; the repository now ships the 15 skills
  named in In scope.
- Human confirmation cannot be proven by a script: `approve-scope` requires the
  `--confirmed-by-human` flag, and the scope log records who approved. The
  scripts enforce the record, not the identity of the typist.
