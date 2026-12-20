---
name: design-data-studio
description: Guide the user through the offline data design studio and save a validated data-spec.json covering storage, entities, relations, access patterns, API surface and non-functional needs. Use when the user wants to model data, choose a store, or sketch an API before building. Do not use to run migrations or generate production code.
disable-model-invocation: true
---

# design-data-studio
Open the offline data studio, guide the user and save `data-spec.json`.

## Overview

Open the offline data studio, work through its seven views, and save
`data-spec.json` under `.forge-kit/specs/`. Every recommendation comes from an
explicit catalog rule with a stated rationale and a heuristic label. The studio
produces specs only.

## When to use

- The user asks to model entities, fields, relations or storage choices.
- Access patterns, API style or non-functional requirements need deciding before
  implementation.
- The user wants PII flags recorded on fields before analytics or audit work.

## When not to use

- The user wants screen flows or visual style: use the flow or UI studio.
- The user wants migrations or code: compile a builder directive citing the
  saved data spec.
- The user wants an analytics tracking plan: use `embed-analytics`.

## Process

1. OPEN the studio. Point the user at `studios/dist/data-studio.html`; it
   is one offline HTML file. If missing, run
   `node scripts/build-studio.cjs --studio data`.
2. SELECT the storage choice. Compare tiles by strengths, costs and example engines.
   The recommendation panel names the catalog rule, states the rationale and
   labels the result heuristic. The user makes the final choice.
3. EDIT entities and fields. Edit entities and fields with type, required, unique and PII
   flags. Keep primary keys required and unique.
4. CHECK the ER diagram. Check the generated SVG shows every entity and relation.
5. UPDATE relations. Set one-to-one, one-to-many or many-to-many and the owning
   side for each relation.
6. LIST access patterns. List reads and writes with relative frequency; these
   drive storage fit through the catalog rules.
7. PICK the API style. Pick REST, GraphQL, RPC or events and review the derived
   endpoint list, labeled heuristic.
8. UPDATE non-functional needs. Set consistency, scale, retention, backup,
   multi-tenancy, auth model, caching, file storage and migration approach.
9. EXPORT the spec. Save as `.forge-kit/specs/data-spec.json`. The export panel
   validates against `data-spec.schema.json`; fix errors before handoff.
10. ROUTE to the next skill or command. Report the spec path, chosen storage, rule id, heuristic
    label and next step: compile a builder directive citing the data spec.

## Hard rules

- Export specs only; migrations and production code belong to the builder role.
- Keep the studio offline; no CDN, fonts, images or analytics by URL.
- State a catalog rule id and rationale for every storage recommendation;
  unexplained advice cannot be reviewed.
- Label derived recommendations and API surfaces heuristic; the user confirms
  the final choice.
- Mark PII fields honestly; privacy rules in analytics and audit depend on the
  flags.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The recommendation is obviously right, skip the rationale." | Advice without a rule id and rationale cannot be challenged or reviewed. |
| "Access patterns can wait until queries exist." | Storage fit is decided by access patterns; collect them first. |
| "Every text field is PII, flag them all." | Over-flagging blocks analytics; flag fields that identify a person. |

## Red flags

- A storage recommendation with no catalog rule and no heuristic label.
- Entities with no primary key or no required flag on the id field.
- Relations whose owning side is unset.
- PII flags missing on email, phone or address fields.

## Verification

- Script-checked: export validates against
  `studios/data/schema/data-spec.schema.json`; storage recommendation carries
  `rule_id`, `rationale` and `heuristic: true`; `build-studio.cjs --check`
  shows no drift; `check-blueprint.cjs` reports entities no screen uses.
- Human-confirmed: the user confirms storage, API style and PII flags.
- Judgment: whether the chosen storage fits the product is human judgment.
