# NOTICE

forge-kit is original work released under the MIT License (see `LICENSE`).
No source code or prose was copied from the reference projects. Only
conceptual ideas were adapted from shallow clones under `./references/`, which
are git-ignored and never imported or executed by shipped files. Per-project
file citations are in `docs/reference-notes.md`.

## Ideas adapted

- **agent-skills** — https://github.com/addyosmani/agent-skills — MIT
  - Skill anatomy sections, anti-rationalization tables, persona composition
    rule, routing eval shape, deterministic validation.
  - `interview-me` -> `clarify-requirements` and `documentation-and-adrs` ->
    `write-adr` (ideas only; rewritten from scratch).
- **superpowers** — https://github.com/obra/superpowers — MIT
  - Verification-before-completion evidence gate, skill testing method, Pi
    package manifest shape (`pi.extensions`, `pi.skills`). No telemetry copied.
- **mattpocock-skills** — https://github.com/mattpocock/skills — MIT
  - User-invoked (`disable-model-invocation: true`) vs. model-invoked split,
    glossary/scope conventions, one-time setup skill.
  - `handoff` -> `write-handoff` (idea only; rewritten from scratch).
- **cloudflare-security-audit** — https://github.com/cloudflare/security-audit-skill — MIT
  - Zero-dependency `.cjs` validators with bounded JSON Schema checks,
    fail-closed gate, verifier independence, baseline content ids, advisor
    that asks before spawning agents.
- **anthropics-skills** — https://github.com/anthropics/skills
  - Apache-2.0 guidance in `skills/skill-creator` (no top-level LICENSE; 18
    skill folders are Apache-2.0; `spec/`, `template/` and `doc-coauthoring`
    have no LICENSE file): two-field frontmatter (`name`, `description`) and
    progressive disclosure. No unlicensed folder content was used.
- **cue-skills** — https://github.com/luvdtu/cue-skills — MIT
  - Preview waiting for `go`, last-directive command, verbatim preservation and
    secret masking.
- **prompt-preflight** — https://github.com/AnotherSamWithADream/prompt-preflight — MIT
  - `//raw` bypass token stripping, coding-context defaults, token-faithfulness
    check, ask-once clarification.
- **prompt-forge** — https://github.com/hyuce/prompt-forge — MIT
  - Post-rewrite intent-preservation and no-invention checks.
- **prompt-improver** — https://github.com/owenob1/prompt-improver — MIT
  - Canonical skill layout, thin plugin/marketplace metadata, gated assumptions.
- **specd** — https://github.com/specd-sdd/specd — MIT
  - Computed and delivered context scoped to the working set.
- **specdd** — https://github.com/specdd/specdd — Apache-2.0
  - Ceremony scales with task size; read context separate from write authority.
- **spec-kit** — https://github.com/github/spec-kit — MIT
  - Gated phases with bounded clarification and handoff artifacts.
- **claude-prompts-mcp** — https://github.com/minipuft/claude-prompts-mcp — MIT
  - Output-bound verification gates, blocking vs. advisory checks, retry
    budgets, transition ownership.
- **pi-subagents** — https://github.com/tintinweb/pi-subagents — MIT
  - Markdown agent files, depth-cap concept, gate-by-command.
- **agents-concerto** — https://github.com/moruno21/agents-concerto — no
  license file found
  - Observed only; nothing borrowed. Triage tiers, worktrees and the
    human-merge stop come independently from the build guide.

## Design vocabulary primary sources

Layout, typography, color, border and motion vocabulary follows WCAG 2.2
(https://www.w3.org/TR/WCAG22/), the W3C Design Tokens Format Module
(https://tr.designtokens.org/format/) and MDN Web Docs. They are cited in
`docs/design-vocabulary-sources.md`; no source text is copied.
