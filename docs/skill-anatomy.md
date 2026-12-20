# Skill anatomy

Every `skills/*/SKILL.md` follows this template. `scripts/validate-skills.cjs`
enforces the frontmatter, line limit, section order and relative links.

## Frontmatter

```yaml
---
name: kebab-case-matching-folder
description: What it does. Use when ... Do not use for ...
disable-model-invocation: true   # user-invoked skills only
---
```

- `name` matches the folder name, lowercase kebab-case, at most 64 characters.
- `description` is at most 1024 characters, has no angle brackets, names when
  to use the skill and when not to use it.
- Frontmatter requires only `name` and `description`; the optional flag marks
  user-invoked skills.
- User-invoked skills set `disable-model-invocation: true`. Model-invoked roles
  and references omit it.

## Sections (in order)

1. `## Overview`: one paragraph, what the skill changes.
2. `## When to use`: concrete triggers, including explicit commands; add a
   `## When not to use` section for exclusions.
3. `## Process`: numbered steps, each with a checkpoint or artifact.
4. `## Hard rules`: at most 7 rules, each with a reason. Reserve `must` for
   these rules.
5. `## Rationalizations`: excuse and rebuttal table. Keep the full table in
   `references/anti-rationalization.md` for the core skill.
6. `## Red flags`: observable signs the process is being skipped.
7. `## Verification`: script-enforced evidence first, then human checkpoints,
   then judgment clearly labeled as human or LLM.

Optional sections such as `## Commands` or `## References` belong between
`When not to use` and `Process`, or after `Verification`.

## Size and disclosure

- `SKILL.md` stays under 150 lines. Move detail into `roles/`, `schemas/`,
  `references/` and `examples/`.
- Links are relative and resolve; `validate-skills.cjs` checks them.
- Scripts live in `skills/compile-directive/scripts/` and run on Node 18+ with zero
  dependencies.
- Invocation split: user-invoked commands (`forge-kit`, `-preview`, `-last`,
  `-setup`) orchestrate; model-invoked role files and scripts hold reusable
  discipline. A user-invoked skill never calls another user-invoked skill.
- Depth cap is 2: roles never invoke roles; personas never invoke personas.
