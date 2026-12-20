# Naming decision

Evaluated on 2026-12-20 with read-only lookups:

- npm: `npm view <name> version`
- PyPI: `https://pypi.org/pypi/<name>/json`
- GitHub: unauthenticated REST API for `users/<name>` and `repos/<name>/<name>`
  (the `gh` CLI was not logged in, so `gh repo view` could not be used).

## Candidate results

| Candidate | npm | PyPI | GitHub account | GitHub `<name>/<name>` repo |
|---|---|---|---|---|
| Edict (recommended default) | taken (`edict` 1.1.1, email notifications) | taken (`edict` 0.51, nested dict helper) | taken (user `edict`) | available (404) |
| Fiat | taken (`fiat` 0.0.1, bill acceptor library) | taken (`FIAT` 0.3.4, finite element tabulator) | taken (user `fiat`) | available (404) |
| Decree | taken (`decree` 0.0.6, arguments resolver) | taken (`decree` 0.2.0, adr-tools port) | taken (user `decree`) | available (404) |
| Mandate | taken (`mandate` 1.1.1, S3 uploader) | taken (`mandate` 2.0.1, Cognito wrapper) | taken (user `mandate`) | available (404) |
| Directive | taken (`directive` 0.1.0, line-delimited parser) | taken (`directive` 1.2.0, agent context scaffolding) | taken (user `directive`) | available (404) |

Every plain-name candidate is taken on both npm and PyPI. Per the naming rule
("if the default is taken on npm or PyPI, take the next available candidate"),
derived forms were checked:

| Derived candidate | npm | PyPI | GitHub account | GitHub repo |
|---|---|---|---|---|
| `edict-skill` | available (404) | available (404) | available (404) | available (404) |
| `edict-cli` | available (404) | available (404) | available (404) | available (404) |

## Selected name

**`edict-skill`**, derived from the recommended default "Edict". It keeps the
commanding idea in neutral language and was available on npm, PyPI and GitHub
at both the account and repo level.

Applied across the repository:

- core skill: `skills/edict-skill/` with frontmatter `name: edict-skill`
- commands: `/edict-skill`, `/edict-skill-preview`, `/edict-skill-last`,
  `/edict-skill-setup`
- state file: `~/.edict-skill/state.json`
- project artifacts: `<repo>/.dictator/` (specified path from the guide)

"Dictator" remains only as a README tagline. Compiled directives stay plain and
technical.

## Assumptions

- The workspace directory stays `dictator/` because the build constraints limit
  changes to repository content.
- Nothing was registered or published; checks were read-only.
