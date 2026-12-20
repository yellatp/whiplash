# Report contract

The executor writes one report per directive to `.forge-kit/report.json`. It is
validated against `report.schema.json` by `verify.cjs`, which then checks the
report against git reality. `schema_version` is the first field.

```json
{
  "schema_version": 1,
  "directive_id": "20261220-fix-checkout-total",
  "status": "done",
  "files_modified": ["src/checkout/total.ts", "tests/checkout.test.ts"],
  "commands_run": [
    {"cmd": "npm run test", "exit": 0}
  ],
  "findings": [
    "Rounded each line item before summing in src/checkout/total.ts:18."
  ],
  "outstanding": []
}
```

## Fields

- `schema_version`: integer, always `1` and always first.
- `directive_id`: matches `directive_id` in `.forge-kit/directive.json`.
- `status`: `done`, `blocked` or `failed`. Only `done` passes verification.
- `files_modified`: every file changed relative to the repository root. It
  matches the actual changed files outside `.forge-kit/`; both missing and extra
  claims fail.
- `commands_run`: commands the executor ran with exit codes. Informational
  only; `verify.cjs` re-runs `acceptance_commands` itself.
- `findings`: evidence-backed results. Investigators rank findings with
  `file:line`, logs or measurements.
- `outstanding`: unfinished items and the decision the human needs next.
- `regression` (optional): for bugfixes and write-tests-first work, record
  `{"test_cmd": "...", "base_ref": "HEAD", "test_path": "tests/x.test.js"}`.
  `verify.cjs` runs `test_cmd` on a temporary worktree at `base_ref` (with
  `test_path` copied in) and requires a non-zero exit before the fix, then
  requires exit 0 in the working tree after the fix.
- Secrets: reference environment variable names only. Literal credentials are
  rejected by the verifier credential scan.

## Script-enforced checks

`node skills/compile-directive/scripts/verify.cjs` enforces:

1. Report schema, `schema_version` first and equal to 1, matching
   `directive_id`, and `status` equal to `done`.
2. Claimed `files_modified` equals actual changed files from
   `git status --porcelain -uall`, ignoring `.forge-kit/`.
3. Every changed file matches `scope_in` and none matches `scope_out`.
4. Changed file count is within `budget.max_files_changed`.
5. `read_only` missions change no files; `test_only` is enforced for non-`qa`
   roles.
6. Every `acceptance_commands` entry re-runs with the shell and exits 0.
7. The diff and changed files contain no common credential pattern.
8. A passing run writes `.forge-kit/baseline.json` with changed files and SHA-256
   content ids; later runs for the same directive fail on baseline drift unless
   `--update-baseline` is passed.
9. Optional `report.regression` evidence: `test_cmd` fails on a temporary
   worktree at `base_ref` and passes in the working tree.

## Judgment, not script-enforced

- Whether a finding is the best root cause.
- Whether UI output looks right.
- Whether acceptance conditions that are not commands are truly met.
- Whether wording is clear.

Label these as human or LLM judgment in reports and reviews. They are not
independent script verification. For `full` missions, the verifier agent is
never the executor; where the harness cannot spawn a second agent,
`verify.cjs` is the only completion authority (see `docs/DELEGATION.md`).
