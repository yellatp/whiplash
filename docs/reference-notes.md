# Reference notes

All repositories were cloned with `git clone --depth=1` into `./references/`
(git-ignored) and read only as untrusted data. No script, hook, package or
network call from them was executed or installed. No telemetry or analytics
code was copied. Ideas only were adapted; no text or code was copied.

## agent-skills — https://github.com/addyosmani/agent-skills (MIT)

- What it does: a pack of engineering workflow skills plus personas, commands,
  hooks, evals and host adapters, with a documented skill anatomy
  (`README.md`, `docs/skill-anatomy.md`, `skills/using-agent-skills/SKILL.md`).
- Borrows: the section contract (Overview, When to Use, Process,
  Rationalizations, Red Flags, Verification), two-column anti-rationalization
  tables, and the rule that personas may call skills but never other personas.
- Borrows: routing eval case shape (positive triggers, negative triggers with
  an owner) and a validator that hard-requires anatomy sections while stripping
  code fences first (`scripts/lib/skill-lint.js`).
- Different: forge-kit keeps one core skill plus three thin user-invoked
  wrappers instead of 26 skills; no shared-reference copy/sync step; no
  hand-rolled YAML/CommonMark parser, only the strict frontmatter subset the
  validator needs.
- Borrows (v0.2): `interview-me` -> `clarify-requirements` and
  `documentation-and-adrs` -> `write-adr` as catalog-selected extra skills.
- Different: deterministic routing and tone checks run in CI; LLM-graded
  behavior evals are not part of CI.

## superpowers — https://github.com/obra/superpowers (MIT)

- What it does: a composable skill library with a session-start bootstrap hook
  and a verification-before-completion discipline
  (`hooks/session-start`, `skills/using-superpowers/SKILL.md`,
  `skills/verification-before-completion/SKILL.md`).
- Borrows: completion claims require fresh verification evidence (run the
  proving command, read exit code and output, then claim), and regression tests
  demonstrate failure before the fix and pass after.
- Borrows: the Pi package shape read from `package.json` (`pi.extensions` and
  `pi.skills`) and `.pi/extensions/superpowers.ts` (ExtensionAPI default export,
  `session_start`, `session_compact`, `context` handlers).
- Different: forge-kit uses firm observable triggers instead of absolute
  compulsion language, and does not ship a mandatory bootstrap that overrides
  session flow. The Pi extension injects a short, non-mandatory reminder and
  performs no telemetry or remote requests.
- Different: completion authority is `verify.cjs` output, not agent memory of a
  previous run or a self-report.

## mattpocock-skills — https://github.com/mattpocock/skills (MIT)

- What it does: small composable skills encoded as user-invoked or
  model-invoked through frontmatter, with shared vocabulary and an explicit
  scope ceiling (`README.md`, `GLOSSARY.md`, `SCOPE.md`,
  `.agents/invocation.md`, `skills/productivity/writing-for-agents/SKILL.md`).
- Borrows: the invocation split using `disable-model-invocation: true` for
  user-invoked skills, model-invoked skills omitting it, and the invariant that
  a user-invoked skill calls model-invoked discipline but never another
  user-invoked skill.
- Borrows: a glossary with definitions and avoided synonyms, a scope file with
  `.out-of-scope/` records, and a one-time per-repository setup skill that
  edits existing files idempotently.
- Borrows: writing-for-agents levers (front-load the trigger, one trigger per
  branch, checkable step completion, prune no-ops, one source of truth).
- Borrows (v0.2): `productivity/handoff` -> `write-handoff` as a
  catalog-selected extra skill.
- Different: one layout and one frontmatter convention are used; per-host
  duplicate policy files are not created. Evidence and gates live in scripts,
  not only in prose.

## cloudflare-security-audit — https://github.com/cloudflare/security-audit-skill (MIT)

- What it does: a security audit skill with zero-dependency `.cjs` validators,
  a bounded JSON Schema interpreter, a fail-closed review gate, a baseline, and
  an advisor that estimates before spawning agents
  (`skills/security-audit/validate-findings.cjs`, `advise.cjs`,
  `diff-review/gate.cjs`, `DELEGATION.md`).
- Borrows: bounded schema-subset validation without dependencies, fail-closed
  handling of malformed output, and exit codes that distinguish pass from
  blocking failure.
- Borrows: the rule that the agent verifying is never the agent that did the
  work, including delegation guidance for harnesses without subagents.
- Borrows: `advise.cjs` behavior (print plan, agent count, estimate, and
  approval questions; start nothing) and a `baseline.json` with content ids
  for later comparison.
- Different: forge-kit estimates say "not measured" until real runs exist;
  no numeric constants are invented. Verifier identity is also checked by
  workflow rule and documented as script-only authority when no second agent is
  available.

## anthropics-skills — https://github.com/anthropics/skills (per-folder licenses)

- What it does: a collection of Agent Skills with a minimal template and
  skill-creator workflow; README states Askills as Apache 2.0 where each folder
  carries its own license (`README.md`, `spec/agent-skills-spec.md`,
  `template/SKILL.md`, `skills/skill-creator/SKILL.md`).
- License facts: no top-level LICENSE. `skills/skill-creator` is Apache-2.0;
  18 skill folders are Apache-2.0; `doc-coauthoring`, `spec/` and `template/`
  have no LICENSE file. `THIRD_PARTY_NOTICES.md` covers bundled third-party
  assets and was not used.
- Borrows (from the Apache-2.0 skill-creator guidance): frontmatter requires
  only `name` and `description`; description carries the trigger guidance;
  progressive disclosure keeps always-loaded metadata small and bundles
  details in references.
- Different: forge-kit adds a small validator for its own anatomy and line
  limit, keeps SKILL.md well under the 500-line guidance, and does not run
  LLM-based eval loops in CI.
- Different: no content was taken from unlicensed folders (`spec/`,
  `template/`, `doc-coauthoring`); only the two-field frontmatter and
  disclosure concepts, which also appear in skill-creator, are used.

## cue-skills — https://github.com/luvdtu/cue-skills (MIT)

- What it does: a Markdown-only prompt-compiler skill family with display-only
  preview and last-command views (`README.md`, `skills/cue-preview/SKILL.md`,
  `skills/cue-last/SKILL.md`).
- Borrows: the preview gate that shows the compiled prompt and waits for the
  literal reply `go`, a last-directive command, verbatim preservation of
  identifiers and numbers, and secret masking.
- Different: `show-last-directive` reprints the persisted
  `.forge-kit/last-directive.json` instead of reconstructing from model context.
- Different: invariants are enforced by `lint-directive.cjs` and `verify.cjs`,
  not by prompt instructions alone.

## prompt-preflight — https://github.com/AnotherSamWithADream/prompt-preflight (MIT)

- What it does: a Python prompt-rewrite pipeline with one pure policy module
  shared by CLI, proxy and hook entries (`README.md`,
  `prompt_enhancer/policy.py`, `prompt_enhancer/engine.py`).
- Borrows: the `//raw` bypass rule with token stripping, coding-context
  defaults, and the token-level faithfulness check that became
  `lint-directive.cjs` grounding.
- Borrows: ask at most one clarifying question, then fold the answer back into
  the compile.
- Different: forge-kit previews a structured directive and fails closed with
  `BLOCKED: MISSING <field>. <what to supply>.` instead of appending context.
- Different: no proxy, hook installer or backend abstraction ships; scripts
  are zero-dependency `.cjs` files.

## prompt-forge — https://github.com/hyuce/prompt-forge (MIT)

- What it does: an instruction-only skill that reframes prompts through
  pre-audit, classify, transform, verify and deliver, with a fallacy table
  (`README.md`, `SKILL.md`, `test-results.md`).
- Borrows: named post-rewrite checks (intent preservation, no invention,
  proportionality) with a defined fail action, and the evidence practice of
  recording baseline failures.
- Different: grounding is script-enforced by `lint-directive.cjs`; completion
  is decided by `verify.cjs`; triage handles proportionality instead of a
  subjective judgment inside the rewrite.

## prompt-improver — https://github.com/owenob1/prompt-improver (MIT)

- What it does: an Agent Skill plus plugin/marketplace manifests that rewrites
  vague requests through an external generator CLI and validates structure
  (`README.md`, `skills/prompt-improver/SKILL.md`,
  `.claude-plugin/marketplace.json`, `tool.json`).
- Borrows: canonical skill folder, thin plugin/marketplace metadata, and an
  assumptions contract that separates confirmed facts from defaults.
- Different: no external generator CLI, no symlinks, no duplicated MCP
  validator; the host agent compiles following SKILL.md while one local
  validator checks the result.

## specd — https://github.com/specd-sdd/specd (MIT)

- What it does: a spec-driven TypeScript monorepo whose core idea is compiled
  and delivered context rather than context discovered by the agent
  (`README.md`, `docs/guide/context-compilation.md`,
  `packages/core/src/application/use-cases/compile-context.ts`).
- Borrows: deterministic context with provenance, scoped to the active working
  set, delivered in a small step-specific payload.
- Different: one context JSON per compile is the whole delivery; there is no
  spec graph, fingerprint cache or lifecycle protocol in v0.1.

## specdd — https://github.com/specdd/specdd (Apache-2.0)

- What it does: small source-adjacent contract files with risk-tiered ceremony
  and a minimal-next-step classifier (`README.md`, `src/.specdd/bootstrap.md`,
  risk how-to pages).
- Borrows: ceremony scales with task size (pass through, fast, standard,
  full), and read context stays separate from write authority.
- Different: no custom DSL or ownership metadata; triage is a short rule list
  and the directive is the only artifact.

## spec-kit — https://github.com/github/spec-kit (MIT)

- What it does: gated specify, plan, tasks and implement command templates
  with bounded clarification and review points (`README.md`,
  `templates/commands/specify.md` through `implement.md`).
- Borrows: explicit phase gates, a bounded clarification count, and handoff
  artifacts between phases (mission id and parent id link investigator and
  builder directives).
- Different: gates end in `verify.cjs` exit codes rather than agent prose or an
  unaudited proceed-anyway path.

## claude-prompts-mcp — https://github.com/minipuft/claude-prompts-mcp (MIT)

- What it does: an MCP server with versioned prompts, chains, review gates and
  rollback (`README.md`, `docs/guides/gates.md`,
  `server/src/engine/execution/pipeline/stages/20-gate-review-stage.ts`).
- Borrows: hard output-bound gates (command exit code is the strictest),
  blocking versus advisory checks, a single owner of transitions, and retry
  budgets.
- Different: gates are standalone scripts over `.forge-kit/` files, not an MCP
  runtime; snapshot rollback is not implemented in v0.1.

## pi-subagents — https://github.com/tintinweb/pi-subagents (MIT)

- What it does: a Pi extension for sub-agents with markdown agent files,
  frontmatter authority, background/foreground spawns and a nesting depth cap
  (`README.md`, `src/custom-agents.ts`, `src/nested-tools.ts`).
- Borrows: markdown agent definitions, the depth-cap concept (documented as
  roadmap), and gate-by-command verification.
- Different: no spawning runtime ships; roles are instruction files the host
  agent reads, and the depth cap is a documented rule (depth 2), not code.

## agents-concerto — https://github.com/moruno21/agents-concerto (no license file)

- What it does: a Claude Code orchestrator that classifies complexity, works in
  isolated worktrees, runs a review loop and stops at open PRs for a human to
  merge (`README.md`, `CLAUDE.md`, `agents/classifier.md`,
  `scripts/worktree-create.sh`).
- Observed: a read-only classifier returning one tier with a "torn, pick
  higher" rule; worktree creation refuses destinations inside the main
  checkout; permissions deny merge operations so the human owns merge.
- Different: no LICENSE file exists anywhere in the repository, so nothing was
  borrowed. Triage tiers, worktrees and the human-approval stop are
  independently specified by the build guide.
- Different: forge-kit records human-approval in the preview step and roadmap;
  worktree creation is a documented command, not automated in v0.1.
