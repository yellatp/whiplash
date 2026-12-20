# Claude Code adapter

## Install

1. Copy the repository to a skills folder, keeping the folder name:

   ```text
   ~/.claude/skills/edict-skill/
   ```

   The core skill is `skills/edict-skill/SKILL.md`; the three thin user-invoked
   wrappers are siblings under `skills/`. Keep the repository layout intact so
   `../edict-skill/` relative links resolve, or install the plugin using
   `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`.

2. Copy `commands/*.md` into `~/.claude/commands/` when your setup does not
   load the plugin command directory.

3. Confirm Node 18+ and git are on PATH.

## Use

- Run `/edict-skill-setup` once per repository.
- Run `/edict-skill <request>` to compile, lint, preview, and execute after
  `go`.
- Run `/edict-skill-preview <request>` for a show-only preview.
- Run `/edict-skill-last` to reprint the saved directive.
- Start a message with `//raw` to bypass compilation.

## Verification

`verify.cjs` is script-enforced. For `full` missions, spawn a separate verifier
agent when the harness supports subagents; otherwise follow
`docs/DELEGATION.md`.
