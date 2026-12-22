# Technical guide

The implementation detail behind the README. This file explains how to install
and use Whiplash, what it ships, and how the pieces fit together.

## Requirements

- Node.js 18 or newer (zero dependencies; nothing to install)
- `git` on PATH
- A host agent that loads Agent Skills (`SKILL.md`) and can run local commands
- Any modern browser for the offline studio HTML files

## Install and first compile

Nothing is published to npm, PyPI or GitHub yet. Clone or copy this repository
into a folder named `whiplash` in your host's skills location, keeping the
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
   /whiplash:setup-project
   /whiplash:compile-directive add dark mode to the settings page and fix the sidebar lint errors
   ```

   The agent runs triage, gathers context, compiles one directive, runs
   `lint-directive.cjs`, and shows the preview. Confirm, edit, or reject. Reply
   `go` to execute.
4. Verify:

   ```text
   node <skill-dir>/scripts/verify.cjs --root .
   ```

   Exit 0 means the script checks passed and `.whiplash/baseline.json` was
   written. No package installation or build step is needed.

Hosts that do not support namespaced commands use the plain skill name, for
example `/compile-directive`.

## Skills

Skill folder names state the outcome. Invocations shown use the name namespace
where the host supports it.

| Skill | Invocation | Outcome |
|---|---|---|
| `compile-directive` | `/whiplash:compile-directive` | Compile, lint, preview, execute and verify one directive. |
| `preview-directive` | `/whiplash:preview-directive` | Compile and show only; never executes. |
| `show-last-directive` | `/whiplash:show-last-directive` | Reprint `.whiplash/last-directive.json`. |
| `setup-project` | `/whiplash:setup-project` | One-time repo setup: ignore `.whiplash/`, check scripts. |
| `choose-skill` | `/whiplash:choose-skill` | Map a situation to one skill and state why. |
| `design-ui-studio` | `/whiplash:design-ui-studio` | Offline UI studio; exports `ui-spec.json` and optional `tokens.css`. |
| `design-flow-studio` | `/whiplash:design-flow-studio` | Offline flow studio with four views; exports `flow-spec.json`. |
| `design-data-studio` | `/whiplash:design-data-studio` | Offline data studio with seven views; exports `data-spec.json`. |
| `view-blueprint` | `/whiplash:view-blueprint` | Feature-by-layer overview HTML and gap report. |
| `embed-analytics` | `/whiplash:embed-analytics` | Vendor-neutral tracking plan; exports `analytics-spec.json`. |
| `audit-project` | `/whiplash:audit-project` | Read-only audits with fail-closed findings gate and baseline. |
| `plan-tests` | model-invoked | Turn acceptance and specs into `test-plan.json`. |
| `write-tests-first` | model-invoked | Red, green, refactor with verifiable regression evidence. |
| `diagnose-bug` | model-invoked | Reproduce, minimize, hypothesize, instrument, fix, guard. |
| `test-in-browser` | model-invoked | Drive the UI through the harness browser tool only. |

`//raw <message>` bypasses compilation, strips the token and one space, and
passes the rest through verbatim. Questions and single named edits pass through
without compilation.

## Design studios and specs

Build and open the offline studios:

```text
node scripts/build-studio.cjs
```

Outputs one self-contained HTML file per studio under `studios/dist/`. Each
file makes no external request: no CDN, web fonts, analytics or URL images.
Catalogs live in `studios/<studio>/catalog/*.json`; adding an option means
adding JSON.

Save exported specs as:

```text
.whiplash/specs/ui-spec.json
.whiplash/specs/flow-spec.json
.whiplash/specs/data-spec.json
.whiplash/specs/analytics-spec.json
```

The `gather-context.cjs` script validates each spec and adds `specs` entries to
context JSON with path, schema version, SHA-256 and summary. The compiler cites
spec fields in `spec_refs`, rejects broken pointers, and emits
`BLOCKED: CONFLICT` when a request contradicts a spec. `scripts/check-blueprint.cjs`
writes `.whiplash/blueprint-gaps.json` and `scripts/build-blueprint.cjs` renders
`.whiplash/blueprint.html`. See `benchmark/README.md` and `docs/design.md` for
the full spec and studio wiring.

## Scripts

Shipped skill scripts in `skills/compile-directive/scripts/`:
`gather-context.cjs`, `lint-directive.cjs`, `verify.cjs`, `advise.cjs`,
`state.cjs`.

Repo tooling in `scripts/`: `validate-skills.cjs`, `lint-tone.cjs`,
`bump-version.cjs`, `rename-project.cjs`, `build-studio.cjs`, `check-tokens.cjs`,
`check-blueprint.cjs`, `build-blueprint.cjs`, `validate-analytics-spec.cjs`,
`gate.cjs`, `lint-terms.cjs`, `check-scope.cjs`.

Every script supports `--help` and exits 0 for it. Run the checks:

```text
npm test
node scripts/validate-skills.cjs
node scripts/lint-tone.cjs
node scripts/lint-terms.cjs
node scripts/check-scope.cjs
node scripts/build-studio.cjs --check
```

## Verification labels

Script-enforced: `lint-directive.cjs` (schema, grounding, secrets),
`verify.cjs` (report schema, claimed vs actual files, scope, budget, authority,
acceptance commands, credentials, baseline), `validate-analytics-spec.cjs`,
`gate.cjs`, `check-tokens.cjs`, `check-blueprint.cjs`, `validate-skills.cjs`,
`lint-tone.cjs`, deterministic studio builds and offline URL scans.

Human-confirmed: preview approval, advise approval, studio choices, spec
conflicts and UI judgment.

Agent/LLM judgment, labeled as such and never described as independent script
verification: root-cause quality, aesthetic fit, severity and impact, test-plan
levels, whether a feature needs an entity. For full missions, verifier
independence is a workflow rule; where no second agent exists, `verify.cjs` is
the only completion authority (`docs/DELEGATION.md`).

## Browser testing status

No browser automation tool was available in the build harness. The studios are
**not browser-tested**: their pure logic is unit tested with `node:test`, built
HTML is checked for external requests and deterministic output, and default
exports validate against their schemas. Interactive flows were not driven in a
real browser; run `test-in-browser` from a harness with a browser tool to
record that evidence.

## Naming

`project.json` declares the name `whiplash`, the specs directory and the state
directory. Skill folders are named by outcome with no name prefix and no
skill suffix. Availability checks and the earlier name inventory are in
`docs/naming.md` and `docs/rename-inventory.md`.

## Repository layout

```text
skills/                  15 skills (compile-directive core plus wrappers, studios,
                         testing, audit, analytics, blueprint, router, catalog extras)
agents/                  optional personas: reviewer, verifier
commands/                slash-command wrappers for user-invoked skills
hooks/                   optional prompt-submit hint helper
studios/                 shared shell/core/ui, ui/flow/data catalogs and schemas, dist HTML
schemas/                 analytics-spec.schema.json, findings.schema.json
scripts/                 build-studio, check-tokens, check-blueprint, build-blueprint,
                         validate-analytics-spec, gate, validate-skills, lint-tone,
                         bump-version, rename-project
benchmark/               the v2 benchmark: runner, grader, drivers, fixtures, tasks
evals/                   routing, tone, studio-specs, audit, tasks.jsonl, run-eval.md
tests/                   node:test unit tests for every script and package invariants
docs/                    design, reference-manifest/notes, naming, skill-anatomy,
                         skill-catalog, DELEGATION, design-vocabulary-sources, adapters,
                         benchmark*, technical-guide
.github/workflows/ci.yml tests, validate-skills, lint-tone
project.json  package.json  LICENSE (MIT)  NOTICE.md  CHANGELOG.md  README.md
AGENTS.md  CLAUDE.md  SCOPE.md  GLOSSARY.md  CONTRIBUTING.md  .gitattributes  .gitignore
```
