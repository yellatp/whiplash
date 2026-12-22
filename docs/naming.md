# Naming decision

## Project name: whiplash

The name is an homage to the 2014 film *Whiplash*. The header image
(`assets/whiplash.png`) is an iconic frame from the film and is the visual
inspiration for the project: precision demanded under pressure, no soft
phrasing. The image is an identity asset only; no film text or code is copied.

`project.json` declares:

```json
{
  "name": "whiplash",
  "tagline": "Harsh commands. Decisive execution.",
  "specs_dir": ".whiplash/specs",
  "state_dir": ".whiplash"
}
```

Read-only availability checks on 2026-12-20 (carried over from the forge-kit
name decision; re-verify for whiplash before any publish):

| Target | Result |
|---|---|
| npm `whiplash` | not re-verified |
| PyPI `whiplash` | not re-verified |
| GitHub user `whiplash` | not re-verified |
| GitHub repo yellatp/whiplash | exists (owner repository, remote of record) |

The owner repository is https://github.com/yellatp/whiplash.git, which is the
git remote of this repository. npm and PyPI availability has not been
re-checked for the whiplash name; do not claim availability until it is
measured. Nothing was registered or published.

## Skill naming

Skill folder names describe the outcome: verb-first, lowercase-hyphen, at most
three words, no name prefix and no -skill suffix. The name appears in the
plugin manifests, README, command namespace and `project.json`.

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

Earlier folder names are recorded in `docs/rename-inventory.md`.

Command namespace examples: `/whiplash:compile-directive`,
`/whiplash:preview-directive`, `/whiplash:show-last-directive`,
`/whiplash:setup-project`. Hosts without namespacing use the plain skill name
from the table. The old folder names remain only in `CHANGELOG.md` and the
historical inventory in `docs/rename-inventory.md`.

## Rename tool

`scripts/rename-project.cjs` reads `project.json`, rewrites legacy name and skill
tokens in content and paths, skips `./references/`, `.git/`, `CHANGELOG.md` and
`docs/rename-inventory.md`, and supports `--dry-run` and `--json`.
