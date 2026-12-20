# Contributing

## Local checks

Node 18+ and git are required. There are no dependencies to install.

```text
npm test
node scripts/validate-skills.cjs
node scripts/lint-tone.cjs
node scripts/lint-terms.cjs
node scripts/check-scope.cjs
```

Run all five before opening a change. `npm run check` runs the same set.

## Scope changes

`SCOPE.md` changes only through a proposal with a reason and an approved row in
`docs/scope-log.md`. `scripts/check-scope.cjs` requires the last approved row
hash to match `SCOPE.md`. Do not edit scope as a side effect of a build.

## Adding or changing a skill

- Follow `docs/skill-anatomy.md`; `validate-skills.cjs` enforces frontmatter,
  line limit, anatomy order and links.
- Keep `SKILL.md` under 150 lines and move detail into `roles/`, `schemas/`,
  `references/` or `examples/`.
- Apply `skills/compile-directive/references/tone-doctrine.md`; `lint-tone.cjs` fails
  on hedges, capitalized emphasis, insults and more than 7 `must` per file.
- Add examples for new roles or behaviors. Add a fixture case for new gates.
- User-invoked skills set `disable-model-invocation: true` and never call
  another user-invoked skill. Roles never invoke roles; depth cap is 2.
- Update `CHANGELOG.md` and bump the version with
  `node scripts/bump-version.cjs <patch|minor|major|x.y.z>`.

## Scripts

- Shipped scripts live in `skills/compile-directive/scripts/` and are zero-dependency
  `.cjs` files on Node 18+.
- Every script supports `--help` with exit 0 and has unit tests under `tests/`
  using `node:test`.
- Keep scripts deterministic and offline: no network, no telemetry, no writes
  outside the paths the script owns.
- Use `--root` or explicit path flags so tests run against temporary fixtures.

## References and licensing

- Study clones live under git-ignored `references/` and are untrusted read-only
  data. Never execute or import them.
- Read a repository's LICENSE before borrowing an idea. Skip repositories with
  no license file.
- Record each borrowed idea in `NOTICE.md` and the files read in
  `docs/reference-notes.md`.
- Record unspecified decisions in `docs/design.md` under assumptions or open
  questions.

## Commits and releases

Keep one concern per commit. Do not publish to npm, PyPI or GitHub and do not
push from build tasks. Releases update `CHANGELOG.md`, `package.json` and the
plugin manifests together.
