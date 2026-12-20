# Naming decision

## v0.2 brand: forge-kit

`brand.json` declares:

```json
{
  "name": "forge-kit",
  "tagline": "Forged in real builds. Lean by design.",
  "specs_dir": ".forge-kit/specs",
  "state_dir": ".forge-kit"
}
```

Read-only availability checks on 2026-12-20:

| Target | Result |
|---|---|
| npm `forge-kit` | available (404) |
| PyPI `forge-kit` | available (404) |
| GitHub user `forge-kit` | taken (account exists) |
| GitHub repo `forge-kit/forge-kit` | available (404) |

The name is available on npm and PyPI, so the owner decision gate is not
triggered. The GitHub account name exists, so a future public repository needs
an owner account other than `forge-kit` or the owner's own account; the repo
name `forge-kit/forge-kit` is unclaimed. Nothing was registered or published.

## Skill naming

Skill folder names describe the outcome: verb-first, lowercase-hyphen, at most
three words, no brand prefix and no `-skill` suffix. The brand appears in the
plugin manifests, README, command namespace and `brand.json`.

| New folder | Invocation |
|---|---|
| `skills/compile-directive` | user-invoked |
| `skills/preview-directive` | user-invoked |
| `skills/show-last-directive` | user-invoked |
| `skills/setup-project` | user-invoked |
| `skills/choose-skill` | user-invoked router |
| `skills/design-ui-studio` | user-invoked |
| `skills/design-flow-studio` | user-invoked |
| `skills/design-data-studio` | user-invoked |
| `skills/view-blueprint` | user-invoked |
| `skills/embed-analytics` | user-invoked |
| `skills/audit-project` | user-invoked |
| `skills/plan-tests` | model-invoked |
| `skills/write-tests-first` | model-invoked |
| `skills/diagnose-bug` | model-invoked |
| `skills/test-in-browser` | model-invoked |

The v0.1 folder names are retired; `docs/rename-inventory.md` lists where they
appeared and `CHANGELOG.md` records the history.

Command namespace examples: `/forge-kit:compile-directive`,
`/forge-kit:preview-directive`, `/forge-kit:show-last-directive`,
`/forge-kit:setup-project`. Hosts without namespacing use the plain skill name
from the table. The old folder names remain only in `CHANGELOG.md` and the
historical inventory in `docs/rename-inventory.md`.

## Rename tool

`scripts/rename-brand.cjs` reads `brand.json`, rewrites legacy brand and skill
tokens in content and paths, skips `./references/`, `.git/`, `CHANGELOG.md` and
`docs/rename-inventory.md`, and supports `--dry-run` and `--json`.
