---
name: write-tests-first
description: Guide red, green, refactor work: write a failing regression test first, make it pass with the smallest fix, then clean up. Use when a bugfix or feature needs proof that the test fails before the fix and passes after. Do not use for exploratory analysis or when no runnable test command exists.
---

# write-tests-first
Write the failing test first, fix the cause, then refactor and verify.

## Overview

Red, green, refactor with evidence. `verify.cjs` checks that the regression
test fails on the pre-change commit and passes after the fix. A test that
passes before the fix proves nothing.

## When to use

- A bugfix needs a regression test that would have caught the defect.
- A feature acceptance condition can be proven by a test.
- A test exists but no one recorded whether it failed before the fix.

## When not to use

- Pure diagnosis with no change: use `diagnose-bug` or investigator.
- UI behavior that only a browser tool can exercise: use `test-in-browser`
  together with this skill.
- No runnable test command exists: report `BLOCKED: MISSING test command. Supply test command and re-run.` first.

## Process

1. WRITE the failing test. Write the smallest test for the reported behavior in the named test
   path. Run it before editing source. Exit criterion: test fails for the
   expected reason, recorded with the command and exit code.
2. RECORD base_ref. Note `base_ref` (normally `HEAD`, the commit before
   the fix) for `verify.cjs`. The test file may be uncommitted; report it in
   `regression.test_path`.
3. FIX with the smallest change. Make the smallest source change that passes the test. Exit
   criterion: the new test and the full relevant suite exit 0.
4. REFACTOR inside scope. Clean names and duplication inside SCOPE. Exit criterion:
   suite stays green and no public API changes without a directive note.
5. ADD regression fields to the report. Add to `.forge-kit/report.json`:

   ```json
   "regression": {"test_cmd": "node tests/value.test.cjs", "base_ref": "HEAD", "test_path": "tests/value.test.cjs"}
   ```

6. VERIFY the result. Run `node skills/compile-directive/scripts/verify.cjs --root .`.
   Exit 0 means the test failed at `base_ref` and passes now. On failure, fix
   the test or the fix; do not drop the regression evidence.

## Hard rules

- Show a failing test before changing source; a test that passes first proves
  nothing.
- Keep the fix minimal to the failing test; drive-by refactors hide cause.
- Record `regression` in the report when a regression test was required; the
  verifier checks both exits.
- Run the full relevant suite before declaring green; a new test can pass while
  old behavior breaks.
- Do not weaken the test to make it pass; fix the cause or report BLOCKED.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The fix is obvious, the test can follow." | A test written after the fix passes against the bug. Write it red first. |
| "The test fails locally, no need to record the command." | `verify.cjs` needs `test_cmd`, `base_ref` and `test_path` to prove red and green. |
| "I will skip the full suite, the new test passes." | Regressions hide in existing tests. Run the relevant suite. |

## Red flags

- Source edited before any failing test run.
- A regression test that already passed at `base_ref`.
- Report missing `regression` after a bugfix.
- Test weakened or skipped to get green.

## Verification

- Script-checked: `verify.cjs` runs `test_cmd` in a worktree at `base_ref`
  with `test_path` copied in and requires non-zero, then requires exit 0 in
  the working tree.
- Human-confirmed: acceptance criteria match the test behavior.
- Judgment: test quality and minimality are reviewer judgment.
