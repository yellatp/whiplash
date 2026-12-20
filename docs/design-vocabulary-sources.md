# Design vocabulary sources

The studio catalogs use primary-source vocabulary for layout, typography,
color, shape and motion. No source text is copied; the links below name the
definitions the option IDs and validation rules follow. All sources were read
as references, not fetched by shipped scripts.

## Accessibility and contrast

- WCAG 2.2, Web Content Accessibility Guidelines: https://www.w3.org/TR/WCAG22/
  - 1.4.3 Contrast (Minimum), AA: 4.5:1 for normal text and 3:1 for large text.
  - 1.4.6 Contrast (Enhanced), AAA: 7:1 for normal text and 4.5:1 for large text.
  - 1.4.11 Non-text Contrast, AA: 3:1 for UI components and focus indicators.
  - 2.4.7 Focus Visible and 2.3.3 Animation from Interactions.
- The studio computes contrast with the WCAG relative-luminance formula and
  reports AA and AAA pass/fail for text on surface, primary on surface and text
  on background in `studios/shared/core/tokens.js`.

## Design tokens

- Design Tokens Format Module (W3C Design Tokens Community Group):
  https://tr.designtokens.org/format/
  - Uses the group-and-token vocabulary (color, typography, spacing, radius,
    shadow, motion) and the idea of named values with types and aliases.
  - The studio emits a `tokens` object in `ui-spec.json` and optional CSS custom
    properties through `toCssVariables`; `scripts/check-tokens.cjs` compares
    those properties with the spec.

## Layout, typography, color, borders and motion

- MDN Web Docs, CSS custom properties: https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties
- MDN Web Docs, CSS color values: https://developer.mozilla.org/en-US/docs/Web/CSS/color_value
- MDN Web Docs, CSS flexible box layout: https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_flexible_box_layout
- MDN Web Docs, CSS grid layout: https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout
- MDN Web Docs, `border-radius`: https://developer.mozilla.org/en-US/docs/Web/CSS/border-radius
- MDN Web Docs, `box-shadow`: https://developer.mozilla.org/en-US/docs/Web/CSS/box-shadow
- MDN Web Docs, `font-family` and system font stacks: https://developer.mozilla.org/en-US/docs/Web/CSS/font-family
- MDN Web Docs, `font-size`: https://developer.mozilla.org/en-US/docs/Web/CSS/font-size
- MDN Web Docs, easing functions: https://developer.mozilla.org/en-US/docs/Web/CSS/easing-function
- MDN Web Docs, `prefers-reduced-motion`: https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion

## Mapping in the catalogs

| Vocabulary | Catalog | Studio behavior |
|---|---|---|
| Contrast AA and AAA | `studios/ui/catalog/color.json` | Contrast ratios computed and displayed; tests assert text contrast. |
| Spacing scale, density, breakpoints | `layoutSystem.json` | Token values in 4pt or 8pt steps, breakpoints and container width. |
| Flex and grid | `layoutType.json`, `layoutSystem.json` | Option previews show tile arrangement; `flex` and `grid` tags. |
| Type scale ratio, weights, line height, letter spacing | `typography.json` | Ratio and rhythm values become typography tokens. |
| Radius, border width, outline, hairline, heavy | `borders.json` | Radius scale and border tokens; preview shapes. |
| Elevation, shadow, glass, tonal layering | `elevation.json` | Shadow token values and surface style labels. |
| Easing, duration, reduced motion | `motion.json`, studio shell CSS | Motion durations and easing tokens; CSS honors reduced motion. |
| Iconography and imagery | `iconography.json` | Preview glyphs and palette tiles; vocabulary labels only. |
