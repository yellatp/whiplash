# OpenCode adapter

## Install

1. Copy the repository into your OpenCode skills directory, keeping the
   `skills/` layout. Many setups use `.opencode/skills/edict-skill/`; confirm
   the directory your OpenCode version loads.
2. Keep the full repository layout so `skills/edict-skill-preview` and the
   sibling wrappers resolve `../edict-skill/` references.
3. Confirm Node 18+ and git are on PATH.

## Use

- Run the setup skill once per repository.
- Run `/edict-skill <request>` to compile, lint, preview and execute after
  `go`.
- `/edict-skill-preview`, `/edict-skill-last`, and `//raw` match the core
  behavior.
- `hooks/user-prompt-submit.cjs` is an optional hint helper if your host
  supports a prompt hook; wire it per `hooks/README.md`.

## Verification

`verify.cjs` is script-enforced. Where OpenCode cannot spawn a verifier agent,
follow `docs/DELEGATION.md`: `verify.cjs` is the only completion authority and
the report labels the completion source as `script`.
