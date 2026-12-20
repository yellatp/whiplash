---
name: design-flow-studio
description: Guide the user through the offline flow design studio and save a validated flow-spec.json covering screens, transitions, features and roles. Use when the user wants to map screens, navigation, error and empty states, or feature priority before building. Do not use to write screen code or generate production code.
disable-model-invocation: true
---

# design-flow-studio
Open the offline flow studio, guide the user and save `flow-spec.json`.

## Overview

Open the offline flow studio, work through four views driven by one state
(flow, screens, feature map, roles), and save `flow-spec.json` under
`.forge-kit/specs/`. The studio exports specs only.

## When to use

- The user asks to map an app's screens, navigation, transitions or user roles.
- A feature needs priority, phase and screen mapping before implementation.
- Error and empty states need to be first-class nodes in a flow.

## When not to use

- The user wants screen styling: use `design-ui-studio`.
- The user wants entities and storage: use `design-data-studio`.
- The user wants production code: compile a builder directive citing the saved
  flow spec.

## Process

1. OPEN the studio. Point the user at `studios/dist/flow-studio.html`; it
   is one offline HTML file. If missing, run
   `node scripts/build-studio.cjs --studio flow`.
2. MAP screens and transitions. Add screens, transitions with trigger and condition labels,
   and keep start, end, error and empty states visible. Checkpoint: every
   screen appears as a node and every transition has a label.
3. SELECT a screen. Pick a screen and add or remove rough wireframe blocks
   from the block palette: header, nav, hero, list, form, table, chart, card
   grid, modal, empty state. No styling belongs here.
4. MAP features and priorities. Assign priority (`must`, `should`, `could`,
   `not now`), phase and carrying screens. Use the `Features x screens` tab
   to check coverage.
5. LIST roles and reach. List personas or roles and the screens each can reach.
6. EXPORT the spec. Save as `.forge-kit/specs/flow-spec.json`. The export panel
   validates against `flow-spec.schema.json`; fix errors before handoff.
7. ROUTE to the next skill or command. Report the spec path, screen count, feature priorities and
   the next step: compile a builder directive citing the flow spec.

## Hard rules

- Export specs only; the builder role writes production code from them.
- Keep the studio offline; no CDN, fonts, images or analytics by URL.
- Keep all four views on one state; an edit in Flow view shows in Screens,
  Feature map and Roles without re-entry.
- Include error and empty states for every flow before approval; they are
  first-class nodes checked by the blueprint gap report.
- Use `must`, `should`, `could` or `not now` for priority; free-form priority
  breaks the feature matrix comparison.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The flow is obvious, skip drawing it." | An obvious flow still needs error and empty states named before code starts. |
| "I will add error states during implementation." | Missing error states are a blueprint gap and a review finding. |
| "Priorities can be sorted later." | Later never sorts them. Assign priority now so phases stay honest. |

## Red flags

- A screen with no exit transition and no terminal type.
- A flow with no error or empty state.
- Feature priorities left blank or outside the enum.
- More than one studio state or hand-edited HTML instead of the studio export.

## Verification

- Script-checked: export validates against
  `studios/flow/schema/flow-spec.schema.json`; `build-studio.cjs --check`
  shows no drift; blueprint gap checks report missing exits and missing error
  or empty states.
- Human-confirmed: the user confirms the feature priorities and role reach.
- Judgment: whether a flow matches real user journeys is human judgment.
