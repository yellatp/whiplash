# forge-kit

*Forged in real builds. Lean by design.*

Compile a messy coding request into a short, imperative, verifiable directive
grounded in repository facts. Show it to the human, execute it with the raw
request attached, and let scripts decide whether the work is done.

## Requirements

- Node.js 18 or newer (zero dependencies; nothing to install)
- `git` on PATH
- A host agent that loads Agent Skills (`SKILL.md`) and can run local commands

## Install and first compile (under 10 minutes)

Nothing is published to npm, PyPI or GitHub yet. Clone or copy this repository
into a folder named `forge-kit`.

1. Place the repository where your host reads skills, keeping the `skills/`
   layout. Examples:
   - Claude Code: `~/.claude/skills/compile-directive/` (or install the plugin from
     `.claude-plugin/plugin.json`). See `docs/adapters/claude-code.md`.
   - Pi: `pi install` with the local path or your repository URL;
     `package.json` declares `pi.extensions` and `pi.skills`. See
     `docs/adapters/pi.md`.
   - Codex and OpenCode: see `docs/adapters/codex.md` and
     `docs/adapters/opencode.md`.
2. Check the context script inside your project repository:

   ```text
   node <skill-dir>/scripts/gather-context.cjs "fix the checkout total"
   ```

   Expected: JSON with `project_id`, `stack`, `commands` and candidate paths.
3. In your agent, run setup once and then the first compile:

   ```text
   /forge-kit:setup-project
   /forge-kit:compile-directive add dark mode to the settings page and fix the sidebar lint errors
   ```

   The agent runs triage, gathers context, compiles one directive, runs
   `lint-directive.cjs`, and shows the preview. Confirm, edit, or reject. On
   `go`, the executor works from the directive plus RAW_INTENT.
4. Write the report and verify:

   ```text
   node <skill-dir>/scripts/verify.cjs --root .
   ```

   Exit code 0 means the script checks passed and `.forge-kit/baseline.json` was
   written.

One compile pass, one lint call and one verify call complete the loop. No
package installation or build step is needed.

## Commands

| Command | Behavior |
|---|---|
| `/forge-kit:compile-directive <request>` | Compile, lint, preview, wait for `go`, execute, verify. |
| `/forge-kit:preview-directive <request>` | Compile, lint, show only. Never executes. |
| `/forge-kit:show-last-directive` | Print `.forge-kit/last-directive.json` as Markdown. |
| `/forge-kit:setup-project` | One-time per-repo setup: `.forge-kit/` ignore, script check. |
| `//raw <message>` | Strip the token and one space; pass the remainder through verbatim. |

Questions and single named edits pass through without compilation. Multi-action,
vague or risky requests compile and preview.

## Scripts

Shipped scripts live in `skills/compile-directive/scripts/`:

| Script | Purpose |
|---|---|
| `gather-context.cjs` | Deterministic repo facts JSON: project id, stack, commands, git state, candidate paths. Fails soft on non-git folders. |
| `lint-directive.cjs` | JSON Schema check, `schema_version` first, grounding of every path and command in context JSON or raw text, credential rejection. Run after compile, before preview. |
| `verify.cjs` | Report schema, claimed-vs-actual files, scope, budget, authority, re-runs acceptance commands, credential scan, baseline write and drift check. Exit 0 = pass. |
| `advise.cjs` | Before a full mission: prints plan, agent count, estimate (`not measured` without data) and approval questions. Starts nothing. |
| `state.cjs` | Minimal mission store (`new`, `set-status`, `resume`) in `~/.forge-kit/state.json`. |

Repo tooling lives in `scripts/`:

| Script | Purpose |
|---|---|
| `validate-skills.cjs` | Frontmatter, 150-line limit, anatomy order, links, roles, schemas, manifests, no reference-clone imports. |
| `lint-tone.cjs` | Banned hedges, capitalized emphasis, insults, max 7 `must` per file. |
| `bump-version.cjs` | Version bump across package and plugin manifests; publishes nothing. |

Every script supports `--help` and exits 0 for it. Run the checks with:

```text
npm test
node scripts/validate-skills.cjs
node scripts/lint-tone.cjs
```

## Implemented in v0.1

- Core skill `skills/compile-directive/SKILL.md` under 150 lines, anatomy compliant,
  with triage, `//raw` bypass, one-pass compile, preview approval, execution
  with RAW_INTENT, verify and one retry.
- Three roles: `investigator` (read-only), `builder` (scoped write), `qa`
  (test-only). Find-and-fix compiles the builder directive only after the
  investigator report exists; `--parent-id` links missions; depth cap 2; roles
  never invoke roles.
- Schemas: `directive.schema.json`, `report.schema.json` plus human contracts;
  both formats start with `schema_version: 1`.
- Nine before/after examples plus a multi-role sequence in
  `skills/compile-directive/examples/`.
- References: `tone-doctrine.md`, `anti-rationalization.md` (14 rows),
  `definition-of-done.md`, `injection-and-secrets.md`.
- Zero-dependency Node 18+ scripts with `--help` and `node:test` unit tests:
  gather-context, lint-directive (with bounded JSON Schema validator), verify
  (with credential scan and baseline), advise, state.
- User-invoked wrappers and commands: `/forge-kit:compile-directive`, `/forge-kit:preview-directive`,
  `/forge-kit:show-last-directive`, `/forge-kit:setup-project`, plus optional prompt hook helper.
- Optional personas `agents/reviewer.md` and `agents/verifier.md`.
- Repo tooling: `validate-skills.cjs`, `lint-tone.cjs`, `bump-version.cjs`,
  tone fixtures, routing evals, CI workflow.
- Adapters and manifests: `.claude-plugin/`, `.codex-plugin/`, `.pi/`,
  `commands/`, and setup guides in `docs/adapters/`.
- Minimal state store (`new`, `set-status`, `resume`).

## Roadmap (not implemented in v0.1)

These are explicitly outside this release and listed in `SCOPE.md`:

- Ministries, councils, chiefs of staff, memory tiers, or a runtime daemon.
- Extra roles beyond investigator, builder and qa.
- Parallel investigators with consolidation, or multi-repo orchestration.
- Project memory files, lesson promotion, cost dashboards and cross-project
  reports.
- Numeric time/cost estimates before measured eval runs exist.
- Snapshot rollback, versioned template bundles, or an MCP/chain runtime.
- Harness-automated spawning, worktree automation or enforced nesting depth
  caps in code.
- Publishing to npm, PyPI or GitHub.
- Harness adapters beyond the thin manifests and setup guides shipped here.

## Verification: script-enforced versus judgment

Script-enforced:

- `lint-directive.cjs`: schema, `schema_version` order, role/authority match,
  fixed verbs, path and command grounding, credential patterns.
- `verify.cjs`: report schema, matching `directive_id`, `status: done`,
  claimed vs actual changed files, scope in/out, file budget, read-only
  authority, acceptance commands re-run to exit 0, credential scan, baseline
  write and drift check.
- `validate-skills.cjs` and `lint-tone.cjs`: package and tone contracts.
- Deterministic tone fixtures (`soft.md` fails, `rude.md` fails, `hard.md`
  passes).

Human or agent judgment, labeled as such and never described as independent
script verification:

- Root-cause quality and whether findings are the best explanation.
- Visual layout and wording clarity.
- Acceptance criteria that are not commands.
- Verifier independence is a workflow rule; where a harness cannot spawn a
  second agent, `verify.cjs` is the only completion authority and the report
  labels the source as `script` (`docs/DELEGATION.md`).

## Evaluation

- `evals/tasks.jsonl`: 24 tasks.
- `evals/routing/compile-directive.json`: 12 should-trigger and 12 should-not-trigger
  cases.
- `evals/tone/`: soft, hard and rude calibration fixtures.
- `evals/run-eval.md`: three arms (raw, structured-polite,
  structured-imperative), metrics, interpretation table.

**Status: not yet run.** No measured results exist yet; the results table is
empty on purpose and no numeric claim in this README is a benchmark result.

## Reference projects

Ideas only were adapted from the projects below; no code or prose was copied,
no telemetry was copied, and nothing under `./references/` is imported or
executed. See `NOTICE.md` and `docs/reference-notes.md` for files read and
license status.

- [agent-skills](https://github.com/addyosmani/agent-skills) (MIT) — skill
  anatomy, anti-rationalization tables, persona rule, routing eval shape
- [superpowers](https://github.com/obra/superpowers) (MIT) — verification
  before completion, skill testing method, Pi package manifest shape
- [mattpocock-skills](https://github.com/mattpocock/skills) (MIT) — user-invoked
  vs model-invoked split, glossary and scope conventions, setup skill
- [cloudflare-security-audit](https://github.com/cloudflare/security-audit-skill) (MIT) —
  zero-dependency `.cjs` validators, fail-closed gates, verifier independence,
  baseline, advisor-before-spawn
- [anthropics-skills](https://github.com/anthropics/skills) (Apache-2.0 in
  `skills/skill-creator`; no top-level LICENSE) — two-field frontmatter and
  progressive disclosure
- [cue-skills](https://github.com/luvdtu/cue-skills) (MIT) — preview and last
  flow, verbatim preservation
- [prompt-preflight](https://github.com/AnotherSamWithADream/prompt-preflight) (MIT) —
  `//raw` bypass, coding profile, token-faithfulness check
- [prompt-forge](https://github.com/hyuce/prompt-forge) (MIT) — post-rewrite
  intent and no-invention checks
- [prompt-improver](https://github.com/owenob1/prompt-improver) (MIT) — Agent
  Skills packaging and assumptions contract
- [specd](https://github.com/specd-sdd/specd) (MIT) — computed, delivered context
- [specdd](https://github.com/specdd/specdd) (Apache-2.0) — ceremony scales with
  task size
- [spec-kit](https://github.com/github/spec-kit) (MIT) — gated phases and
  bounded clarification
- [claude-prompts-mcp](https://github.com/minipuft/claude-prompts-mcp) (MIT) —
  output-bound gates and retry budgets
- [pi-subagents](https://github.com/tintinweb/pi-subagents) (MIT) — agent files
  and depth-cap concept
- [agents-concerto](https://github.com/moruno21/agents-concerto) — no license
  file found; observed only, nothing borrowed

## Naming

Plain candidates (forge-kit, Fiat, Decree, Mandate, Directive) were all taken on
npm and PyPI, so the skill ships as `forge-kit`, derived from the recommended
default "forge-kit". Availability checks and assumptions are in `docs/naming.md`.

## Repository layout

```text
skills/
  forge-kit/            core: SKILL.md, roles, schemas, examples, references, scripts
  preview-directive/    user-invoked show-only wrapper
  show-last-directive/       user-invoked last-directive wrapper
  setup-project/      user-invoked one-time setup wrapper
agents/                   optional personas: reviewer, verifier
commands/                 slash-command wrappers
hooks/                    optional prompt-submit hint helper
.claude-plugin/           plugin and marketplace manifests
.codex-plugin/            Codex manifest
.pi/                      Pi extension and manifest wiring (package.json pi field)
evals/                    routing, tone fixtures, tasks.jsonl, run-eval.md
scripts/                  repo tooling: validate-skills, lint-tone, bump-version
tests/                    node:test unit tests for every script
docs/                     design, reference-notes, naming, skill-anatomy, DELEGATION, adapters
.github/workflows/ci.yml  tests, validate-skills, lint-tone
AGENTS.md  CLAUDE.md  SCOPE.md  GLOSSARY.md  CONTRIBUTING.md  CHANGELOG.md
LICENSE (MIT)  NOTICE.md  package.json  .gitignore
```

## License

MIT. See `LICENSE`.
