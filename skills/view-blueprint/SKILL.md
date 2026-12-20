---
name: view-blueprint
description: Read any subset of the UI, flow, data, analytics and test specs and render one offline overview HTML with a feature-by-layer matrix and gap report. Use when the user wants to see the whole application at once or check spec consistency before building. Do not use to edit specs or fix gaps automatically.
disable-model-invocation: true
---

# view-blueprint
Show the offline blueprint overview and report spec gaps.

## Overview

Turn saved specs under `.forge-kit/specs/` into one offline HTML overview and a
deterministic gap report. Gaps are reported for the human, never auto-fixed.

## When to use

- The user asks for an overview of the whole app or a feature-by-layer matrix.
- Before compiling a large builder directive, to check the specs line up.
- After editing specs, to see whether entities, screens, analytics events and
  tests connect.

## When not to use

- The user wants to change a spec: open the matching studio.
- The user wants code: compile a builder directive citing the specs.
- The user only has one spec and wants its gaps: run `check-blueprint.cjs`
  directly.

## Process

1. READ the saved specs. Use `.forge-kit/specs/` or the directory the user names.
   Any subset of `ui-spec.json`, `flow-spec.json`, `data-spec.json`,
   `analytics-spec.json` and optional `test-plan.json` is valid.
2. RUN check-blueprint.cjs. Run:

   ```text
   node scripts/check-blueprint.cjs --specs .forge-kit/specs
   ```

   It writes `.forge-kit/blueprint-gaps.json`. Checkpoint: report file exists
   and lists gaps or an empty list.
3. SHOW the overview. Run:

   ```text
   node scripts/build-blueprint.cjs --specs .forge-kit/specs --out .forge-kit/blueprint.html
   ```

   Open the HTML file for the user. It shows the feature-by-layer matrix with
   columns UI, Flow, Data, Analytics and Tests.
4. REPORT results with sources. List each gap by rule: feature needing an entity, entity no
   screen uses, dead-end screen, missing error or empty state, analytics event
   referencing an unknown screen or entity, unsupported schema version.
5. STOP. Propose fixes for the user to approve in the relevant studio.
   Change no spec file.

## Hard rules

- Report gaps; do not auto-fix specs. Reason: spec edits are the user's design
  decisions and belong in the named studio.
- Keep the viewer offline; no CDN, fonts, images or analytics by URL.
- Treat unsupported `schema_version` as a gap; the checker reads version 1 only.
- Name the rule and subject for every gap; vague warnings cannot be triaged.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The missing entity is obvious, add it to the data spec." | Spec edits belong to the user in the data studio. Report the gap and wait. |
| "No flow spec, so there are no gaps." | State which specs are present. An analytics event with no flow screen is still unknown. |
| "I will fix the dead-end by adding a transition." | Propose the transition. The user approves it in the flow studio. |

## Red flags

- A gap report with no rule names.
- Spec files changed by the viewer.
- An overview HTML that loads an external asset.
- Gaps silently removed from the report.

## Verification

- Script-checked: `check-blueprint.cjs` writes `blueprint-gaps.json`;
  `build-blueprint.cjs` writes one offline HTML file with the five layers.
- Human-confirmed: the user accepts or rejects each proposed gap fix.
- Judgment: whether a feature really needs an entity is flagged by the
  heuristic rule and confirmed by the human.
