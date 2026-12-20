---
name: write-adr
description: Record one architecture decision as a short ADR with context, options, decision, consequences and status. Use when the user chooses a design direction, storage engine, API style or other hard-to-reverse decision and wants it recorded. Do not use for reversible code edits, meeting notes or multi-decision brainstorms.
disable-model-invocation: true
---

# write-adr
Record one architecture decision as a short ADR.

## Overview

Write one decision record under `docs/adr/` using the project's existing ADR
folder and numbering when present. One decision per file; decisions are dated
and reversible only by a newer ADR.

## When to use

- The user decides a storage choice, API style, auth model or other costly
  decision and asks to record it.
- A spec change contradicts an earlier decision and needs a superseding record.
- The blueprint or audit points at a decision that was never written down.

## When not to use

- The decision is a routine code edit or formatting choice: no ADR needed.
- The user wants to compare options without deciding: use
  `clarify-requirements` or the matching design studio.
- The user wants several decisions in one file: split into one ADR per decision.

## Process

1. READ existing decision records. Look in `docs/adr/` or `docs/decisions/`. Reuse the
   existing template, numbering and filename style. If none exists, create
   `docs/adr/NNNN-<slug>.md` with `NNNN` one above the latest.
2. WRITE the title and status. Write the decision in the title. Set status `proposed`
   or `accepted` to match the user's state.
3. GATHER context. State the forces: requirements, specs cited with paths, and the
   constraint that makes this decision necessary. Cite spec fields rather than
   pasting them.
4. LIST options. List two or three real options with one strength and one cost
   each. Include the rejected options so the next reader knows they were seen.
5. WRITE the decision. State the chosen option in one short paragraph, plus the rule
   for using it and the trigger for revisiting it.
6. LIST consequences. List what becomes easier, what becomes harder and what
   must be true for the decision to hold.
7. ADD links. Add a link from the relevant spec, README or handoff when one
   exists. Record the ADR path in the final report.

## Hard rules

- Write one decision per file; mixed decisions cannot be superseded cleanly.
- Record options considered and why each was rejected; a decision without
  alternatives reads as an announcement.
- Cite spec paths or file:line evidence; vague context ages badly.
- Mark the status honestly: `proposed` until the user accepts.
- Do not rewrite an accepted ADR; add a new one that supersedes it.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The decision is obvious, skip the options." | The next reader does not inherit your context. List rejected options. |
| "I will update the accepted ADR in place." | In-place edits erase history. Add a superseding ADR and link it. |
| "Status can be accepted later." | Use proposed until the user accepts; status is a fact, not a hope. |

## Red flags

- More than one decision in a file.
- No options listed or no reason each was rejected.
- An accepted ADR edited in place.
- Context with no spec path or file evidence.

## Verification

- Script-checked: `validate-skills.cjs` confirms anatomy and description;
  `lint-tone.cjs` applies to prose.
- Human-confirmed: the user accepts the ADR status and decision text.
- Judgment: option quality and consequence accuracy are reviewer judgment.
