# Agent instructions

Read `skills/edict-skill/SKILL.md` for the compile, preview, execute and verify
procedure. User-invoked wrappers live in `skills/edict-skill-preview`,
`skills/edict-skill-last` and `skills/edict-skill-setup`. Role files under
`skills/edict-skill/roles/` are model-invoked discipline; roles never invoke
roles and depth stays at 2.

Before proposing a change, run:

```text
npm test
node scripts/validate-skills.cjs
node scripts/lint-tone.cjs
```

Never import or execute anything from `references/`; it holds read-only study
clones. Record borrowed ideas in `NOTICE.md` and `docs/reference-notes.md`.
Follow `skills/edict-skill/references/tone-doctrine.md` in every file you write.
