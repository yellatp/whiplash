---
name: design-ui-studio
description: Guide the user through the offline UI design studio and save a validated ui-spec.json with optional tokens.css. Use when the user wants to choose visual direction, layout, color, typography or component style before UI code is written. Do not use to generate production code or to run the app.
disable-model-invocation: true
---

# design-ui-studio
Open the offline UI studio, guide the user and save `ui-spec.json`.

## Overview

Open the offline UI studio, help the user choose a visual direction from
catalog tiles, and save the resulting `ui-spec.json` (and optional
`tokens.css`) under `.forge-kit/specs/`. The studio exports specs only; the
builder role turns them into code.

## When to use

- The user asks to design or restyle an interface before implementation.
- A UI request needs an explicit direction for layout, color, type, shape,
  elevation, texture, iconography, motion or components.
- The user wants a design token file that matches a chosen spec.

## When not to use

- The user wants production code now: compile a builder directive citing the
  saved spec.
- The user only needs a tiny style tweak with a named value.
- The user wants a flow or data model: use `design-flow-studio` or
  `design-data-studio`.

## Process

1. OPEN the studio. Point the user at `studios/dist/ui-studio.html`; it is
   one offline HTML file with no network requests. If the file is missing, run
   `node scripts/build-studio.cjs --studio ui`.
2. SELECT the direction. Start from an art-direction preset or shuffle unlocked
   fields. Lock fields to hold them. Use compare to view two directions side
   by side and the vocabulary panel for plain-language definitions.
3. CHECK the dimensions. Walk the dimensions: art direction, layout type, layout
   system, composition, color (harmony, semantic roles, light/dark/both, WCAG
   2.2 AA/AAA contrast), typography, borders and shape, elevation, texture,
   iconography and imagery, motion, components.
4. EXPORT the spec. Use Copy JSON or Download JSON. Save the file as
   `.forge-kit/specs/ui-spec.json`. Save `tokens.css` when the user wants a
   stylesheet from the same tokens.
5. VALIDATE the export. The export panel must read "Valid against the ui spec schema".
   When CSS exists, run:

   ```text
   node scripts/check-tokens.cjs --spec .forge-kit/specs/ui-spec.json --css <css-file>
   ```

   Checkpoint: exit 0.
6. ROUTE to the next skill or command. Report the spec path, chosen art direction, contrast result
   and next step: compile a builder directive that cites the spec fields.

## Hard rules

- Export specs only; production code is the builder role's job from the spec.
- Keep studios offline; no CDN, fonts, images or analytics by URL.
- Treat contrast results from the studio as the check source; the studio shows
  WCAG 2.2 AA and AAA ratios for the chosen pairs.
- Keep the user's explicit choices; apply a preset only when they pick it.
- Confirm the saved JSON validates before handoff; an invalid spec blocks the
  compiler from citing it.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The default preset is fine, skip the studio." | The default is one preset. Confirm the direction with the user before code. |
| "I will generate the CSS by hand from the screenshot." | Export `tokens.css` and check it with `check-tokens.cjs`. |
| "The spec can be fixed after the build." | The compiler rejects ungrounded spec pointers. Validate first. |

## Red flags

- A chosen field changed without the user picking or shuffling it.
- A UI spec saved without running the studio export validation.
- CSS custom properties that differ from the spec tokens.
- Any network request or external asset in the studio file.

## Verification

- Script-checked: studio export validates against
  `studios/ui/schema/ui-spec.schema.json`; `check-tokens.cjs` exits 0 when CSS
  is present; `build-studio.cjs --check` shows no drift.
- Human-confirmed: the user confirms the chosen direction and contrast result.
- Judgment: aesthetic fit is human judgment, not a script result.
