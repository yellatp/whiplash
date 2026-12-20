# OpenCode adapter

## Install

1. Copy the repository into your OpenCode skills directory, keeping the
   `skills/` layout. Many setups use `.opencode/skills/compile-directive/`; confirm
   the directory your OpenCode version loads.
2. Keep the full repository layout so `skills/compile-directive-preview` and the
   sibling wrappers resolve `../compile-directive/` references.
3. Confirm Node 18+ and git are on PATH.

## Use

- Run the setup skill once per repository.
- Run `/forge-kit:compile-directive <request>` to compile, lint, preview and execute after
  `go`.
- `/forge-kit:preview-directive`, `/forge-kit:show-last-directive`, and `//raw` match the core
  behavior.
- `hooks/user-prompt-submit.cjs` is an optional hint helper if your host
  supports a prompt hook; wire it per `hooks/README.md`.

## Verification

`verify.cjs` is script-enforced. Where OpenCode cannot spawn a verifier agent,
follow `docs/DELEGATION.md`: `verify.cjs` is the only completion authority and
the report labels the completion source as `script`.
