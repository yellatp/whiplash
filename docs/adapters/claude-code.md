# Claude Code adapter

## Install

1. Copy the repository to a skills folder, keeping the folder name:

   ```text
   ~/.claude/skills/compile-directive/
   ```

   The core skill is `skills/compile-directive/SKILL.md`; the three thin user-invoked
   wrappers are siblings under `skills/`. Keep the repository layout intact so
   `../compile-directive/` relative links resolve, or install the plugin using
   `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`.

2. Copy `commands/*.md` into `~/.claude/commands/` when your setup does not
   load the plugin command directory.

3. Confirm Node 18+ and git are on PATH.

## Use

- Run `/forge-kit:setup-project` once per repository.
- Run `/forge-kit:compile-directive <request>` to compile, lint, preview, and execute after
  `go`.
- Run `/forge-kit:preview-directive <request>` for a show-only preview.
- Run `/forge-kit:show-last-directive` to reprint the saved directive.
- Start a message with `//raw` to bypass compilation.

## Verification

`verify.cjs` is script-enforced. For `full` missions, spawn a separate verifier
agent when the harness supports subagents; otherwise follow
`docs/DELEGATION.md`.
