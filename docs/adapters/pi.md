# Pi adapter

Built from the Pi packaging read in the superpowers reference
(`package.json` `pi` field and .pi/extensions/superpowers.ts) and the
pi-subagents manifest.

## Manifest

Root `package.json` declares:

```json
"keywords": ["pi-package", "agent-skills", "prompt-compiler", "coding-agents", "verification"],
"pi": {
  "extensions": ["./.pi/extensions/whiplash.ts"],
  "skills": ["./skills"]
}
```

Pi discovers the four skills under `skills/` and loads the extension.

## Extension

`.pi/extensions/whiplash.ts` exports a default function taking
`ExtensionAPI` from @earendil-works/pi-coding-agent. It registers
`session_start` and `context` handlers and appends one short reminder message
at the end of provider context when the marker is absent. It makes no network
calls, performs no telemetry and writes no files.

## Install and use

Install the package with pi install using your local path or repository URL
(host command: see Pi documentation). Then:

- `/whiplash:setup-project` once per repository.
- `/whiplash:compile-directive <request>` to compile and preview; reply `go` to execute.
- `/whiplash:preview-directive`, `/whiplash:show-last-directive`, and `//raw` behave as in the core
  skill.

## Verification

The Pi runtime was not executed in this repository's tests. The extension uses
only APIs read from the superpowers reference; record any runtime mismatch in
`docs/design.md` under Open Questions.
