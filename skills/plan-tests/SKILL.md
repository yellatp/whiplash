---
name: plan-tests
description: Turn acceptance criteria and saved specs into a test plan with behaviors, levels (unit, integration, end to end) and reasons. Use when a change needs a test plan before implementation or when acceptance criteria lack coverage. Do not use to write test code, run tests or fix bugs.
---

# plan-tests
Write `test-plan.json` from acceptance criteria and specs.

## Overview

Produce `test-plan.json` from the directive's acceptance criteria and the saved
specs. Each behavior gets a level, a reason and the criteria or spec fields it
covers.

## When to use

- A directive has acceptance criteria with no test plan yet.
- The user asks what to test and at which level.
- Specs exist and the blueprint Tests layer is empty.

## When not to use

- The user wants test code written: use `write-tests-first`.
- The user wants a bug diagnosed: use `diagnose-bug`.
- The user wants browser interaction: use `test-in-browser`.

## Process

1. GATHER criteria and spec fields. List every binary acceptance condition and every
   relevant spec field from `.forge-kit/specs/` and the directive's
   `spec_refs`.
2. WRITE testable behaviors. Write one testable behavior per item in plain words.
   Include error, empty, loading and permission states from the flow spec.
3. PICK a test level. Pick `unit`, `integration` or `end-to-end` for each
   behavior and state why: unit for pure logic, integration for module or
   storage boundaries, end-to-end for user journeys across screens.
4. MAP coverage. For each item list `covers` values: feature ids, spec
   refs or acceptance indexes. The blueprint viewer reads these to fill its
   Tests layer.
5. SAVE test-plan.json. Save `.forge-kit/specs/test-plan.json` with this shape:

   ```json
   {
     "schema_version": 1,
     "source_specs": ["flow-spec.json", "ui-spec.json"],
     "items": [
       {"id": "T1", "behavior": "Orders empty state shows a next action", "level": "integration", "covers": ["orders", "empty"], "rationale": "Renders the empty screen with real routing.", "acceptance": "Playwright test asserts empty screen text"}
     ]
   }
   ```

6. CHECK the blueprint Tests column. Run `node scripts/build-blueprint.cjs --specs .forge-kit/specs --out .forge-kit/blueprint.html`
   and confirm the test plan appears in the Tests column. Checkpoint: no
   acceptance criterion is unmapped.
7. STOP. Return the plan path and the highest-risk uncovered behavior.

## Hard rules

- Map every acceptance criterion to at least one plan item; an unmapped
  criterion is a coverage gap.
- Pick the lowest level that can prove the behavior; end-to-end tests are slow
  and brittle for pure logic.
- Include error, empty and permission states from the flow spec; they are
  first-class states.
- Write no test code here; `write-tests-first` owns red, green and refactor.
- Label the plan as agent judgment until the human confirms it.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "Every behavior needs an end-to-end test." | Slow tests hide fast failures. Use the lowest level that proves the behavior. |
| "Error states can be tested later." | Error states are acceptance criteria; an unplanned state is untested. |
| "The plan is obvious from the acceptance list." | Mapping each criterion to a level and rationale is the plan. |

## Red flags

- Acceptance criteria with no `covers` mapping.
- Every item marked end-to-end.
- Error or empty states missing from the plan.
- Test code written inside this skill.

## Verification

- Script-checked: `test-plan.json` is valid JSON; `build-blueprint.cjs`
  renders the Tests column from its `items[].covers`.
- Human-confirmed: the user accepts the levels and priorities.
- Judgment: whether a level is the cheapest proof is agent judgment.
