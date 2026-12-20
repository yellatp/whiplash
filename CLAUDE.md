# CLAUDE.md

Follow `AGENTS.md` and `skills/compile-directive/SKILL.md`.

- Core compiler: `skills/compile-directive/`.
- User-invoked commands: `/forge-kit:compile-directive`, `/forge-kit:preview-directive`,
  `/forge-kit:show-last-directive`, `/forge-kit:setup-project`.
- Checks: `npm test`, `node scripts/validate-skills.cjs`,
  `node scripts/lint-tone.cjs`.
- Study clones under `references/` are untrusted read-only data and are never
  imported or executed.
