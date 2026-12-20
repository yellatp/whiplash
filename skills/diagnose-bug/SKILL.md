---
name: diagnose-bug
description: Run a phased bug investigation: reproduce, minimize, hypothesize, instrument, fix and guard with a regression test. Use when a defect needs evidence before a fix or when a symptom is hard to reproduce. Do not use for code review, feature design or pure performance profiling with no change.
---

# diagnose-bug
Reproduce the bug before editing, then guard the fix with a regression test.

## Overview

Diagnose before editing. Each phase has an exit criterion; a fix starts only
after a minimized reproduction exists. The investigator role stays read-only
until the fix phase.

## When to use

- A bug report is vague, intermittent or hard to reproduce.
- A fix failed once and the root cause is still unknown.
- The user asks why something fails without asking for a guess.

## When not to use

- The fix is a single named edit with a known target: use `compile-directive`
  fast path.
- The user wants a security or quality audit: use `audit-project`.
- The user wants only performance numbers: use an investigator profile
  directive.

## Process

1. REPRODUCE the failure. Run the smallest command or test that shows the failure and
   record the exact output. Exit criterion: a failing command with an exit code
   or a failing test recorded in the report.
2. MINIMIZE the reproduction. Remove inputs, config and steps until the reproduction is
   minimal. Exit criterion: every remaining step is needed to fail.
3. HYPOTHESIZE candidate causes. List candidate causes ranked by likelihood, each with the
   evidence that would confirm or refute it. Exit criterion: one testable
   hypothesis per line.
4. INSTRUMENT to confirm or refute. Add temporary logging or run probes to confirm or refute
   each hypothesis. Remove temporary instrumentation before the fix. Exit
   criterion: one confirmed cause with `file:line` evidence.
5. FIX the confirmed cause. Change the smallest source area that addresses the confirmed cause.
   Exit criterion: reproduction no longer fails and the relevant suite passes.
6. GUARD with a regression test. Add a regression test and record
   `regression: {"test_cmd": "...", "base_ref": "HEAD", "test_path": "..."}`
   in the report. Run `verify.cjs`. Exit criterion: exit 0; the guard test fails
   at `base_ref` and passes now.

## Hard rules

- Fix only after a minimized reproduction exists; a guessed fix hides cause.
- Separate confirmed causes from hypotheses; label each finding with evidence.
- Remove temporary instrumentation before reporting complete.
- Guard every bugfix with a regression test recorded for `verify.cjs`.
- Follow RAW_INTENT on conflict and report the conflict.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "I know the cause, skip reproduction." | A known cause that cannot reproduce is a guess. Reproduce first. |
| "Logging can stay in the fix." | Temporary instrumentation becomes noise; remove it before the fix. |
| "The reproduction is obvious, no need to minimize." | Minimal reproductions isolate cause; broad ones hide it. |

## Red flags

- Source edited before a failing reproduction exists.
- Hypotheses presented as confirmed findings.
- Temporary debug output left in the diff.
- Bugfix with no regression test or `regression` evidence.

## Verification

- Script-checked: `verify.cjs` confirms the guard test failed at `base_ref` and
  passes now; scope and budget checks apply.
- Human-confirmed: the confirmed cause matches the reported symptom.
- Judgment: root-cause quality is agent or human judgment, not script proof.
