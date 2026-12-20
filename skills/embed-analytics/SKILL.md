---
name: embed-analytics
description: Plan analytics UI and event instrumentation for an application from its saved UI, flow and data specs, then export a validated analytics-spec.json. Use when the user wants dashboards, KPI cards, charts, a tracking plan or privacy-safe event design. Do not use to integrate a provider SDK, add network calls or write production code.
disable-model-invocation: true
---

# embed-analytics
Define the analytics questions, tracking plan and dashboards in `analytics-spec.json`.

## Overview

Turn product questions into a vendor-neutral tracking plan and dashboard
definitions under `.forge-kit/specs/analytics-spec.json`. The skill covers the
analytics UI and the event instrumentation that feeds it. The builder role
implements the UI from the spec; provider choice and keys stay with the user.

## When to use

- The user asks to add dashboards, KPI cards or charts to an application.
- Events need a tracking plan with trigger screens, PII flags and consent.
- Analytics placement needs choosing: dedicated page, embedded cards, drawer or
  widget.

## When not to use

- The user asks to install or configure a vendor SDK, or to send events over the
  network: out of scope by `SCOPE.md`.
- The user wants event shape decided before product questions: define the
  questions first.
- The user wants data storage or entity modeling: use `design-data-studio`.

## Process

1. READ the saved specs. Load any saved `ui-spec.json`, `flow-spec.json` and
   `data-spec.json` from `.forge-kit/specs/`. Note the screens and entities that
   exist and the UI tokens for styling.
2. DEFINE product questions first. List the questions the user wants answered and
   the decision each drives. Add no chart before its question exists.
3. WRITE the tracking plan. For each event record id, name, description,
   trigger screen, optional entity, properties with type, PII flag and consent
   requirement, plus event-level PII and consent flags.
4. DEFINE dashboards. For each metric record chart type (`kpi`, `line`,
   `bar`, `donut`, `table`), placement and refresh rate.
5. PICK placement with a reason. Pick `dedicated-page`, `embedded-cards`,
   `drawer` or `widget` and state the rationale in `placement_rationale`.
6. APPLY privacy rules. Set `consent_gating`, `pii_minimization`,
   `raw_identifiers_allowed` and `consent_required`. Flag every PII event and
   property with `consent_required: true`; no raw identifiers in event
   properties unless the spec flags them and the user approves.
7. SAVE the analytics spec. Save `.forge-kit/specs/analytics-spec.json`. The schema
   is `schemas/analytics-spec.schema.json`; validate with:

   ```text
   node scripts/validate-analytics-spec.cjs --spec .forge-kit/specs/analytics-spec.json
   ```

   Checkpoint: exit 0.
8. ROUTE UI rules to the builder. Tell the builder to use the project's `ui-spec` tokens
   and cover loading, empty, error and no-permission states. Charts need text
   alternatives and keyboard access. Lazy load analytics, bound query size and
   avoid blocking render.
9. STOP at the spec. Integrate no provider SDK and add no network call.

## Hard rules

- Keep providers out; shipped scripts and specs make no network calls.
- Require a consent flag on PII; a validator failure blocks the spec.
- Ask the product questions before charts; a chart without a question is noise.
- Use the UI spec tokens for analytics surfaces; separate styling breaks the
  chosen design.
- Label derived metrics or heuristics when they appear; the user confirms them.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "We can add the vendor SDK while we are here." | SDK choice and keys belong to the user; this skill stops at the spec. |
| "Email is fine in an event property." | Raw identifiers need explicit approval and a PII flag; default to false. |
| "Charts do not need text alternatives." | Accessibility applies to charts. Provide a table or summary alternative. |

## Red flags

- Events with no trigger screen.
- PII events or properties without `consent_required: true`.
- A placement with no rationale.
- Any network request or provider import in generated specs or scripts.

## Verification

- Script-checked: `scripts/validate-analytics-spec.cjs` exits 0 (schema plus
  privacy rules); `check-blueprint.cjs` reports events referencing unknown
  screens or entities.
- Human-confirmed: the user approves the questions, placement and PII flags.
- Judgment: whether the chosen metrics answer the product question is human
  judgment.
