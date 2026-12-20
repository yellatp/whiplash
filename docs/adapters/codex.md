# Codex adapter

## Install

1. Copy the repository into your Codex skills location with the same folder
   layout. `.codex-plugin/plugin.json` points Codex at `./skills/`.
2. Keep `commands/` available for hosts that read Markdown command wrappers, or
   invoke the skills by reading their `SKILL.md`.
3. Confirm Node 18+ and git are on PATH.

## Use

Ask Codex to read `skills/compile-directive/SKILL.md` and follow the request, or use
the command wrappers if your host loads `commands/`.

- First run per repository: setup skill (`skills/compile-directive-setup/SKILL.md`).
- Compile and execute: core skill with `/forge-kit:compile-directive <request>`.
- Show only: preview skill.
- Reprint last: last skill.
- `//raw` bypasses compilation.

Codex manifests here follow the shape read from the agent-skills reference:
`name`, `version`, `description`, `author`, `license`, `skills` and an
`interface` block. Confirm host-specific fields against your Codex version;
unverified fields are recorded in `docs/design.md`.
