---
name: edict-skill-preview
description: Compile a coding request into an edict-skill directive and show the preview without executing it. Use when the user runs /edict-skill-preview. Do not use to execute work or answer general questions.
disable-model-invocation: true
---

# edict-skill-preview

## Overview

Compile and show. This user-invoked skill runs the same grounding and lint gates
as the core compiler, saves the directive, and stops before execution. It reads
the shared model-invoked files in `../edict-skill/` directly and never invokes
another user-invoked skill.

## When to use

- The user runs `/edict-skill-preview <request>`.
- They want to inspect a directive or estimate scope before running it.

## When not to use

- The user wants execution: direct them to `/edict-skill`.
- Questions, discussion, or single named edits: answer or show the one-line
  command directly.
- Messages starting with `//raw`: strip the token and one space, show the
  remainder verbatim, and stop.

## Process

1. **Raw bypass.** If the message starts with `//raw`, show the remainder
   verbatim and stop.
2. **Triage.** For a question or single named edit, show "No directive needed"
   plus the direct answer or one-line edit and stop.
3. **Context.** Run `node <edict-skill-dir>/scripts/gather-context.cjs "<request>"`
   and save stdout to `.dictator/context.json` (where `<edict-skill-dir>` is the
   folder holding `edict-skill/SKILL.md`).
4. **Role.** Pick `investigator`, `qa` or `builder` using the rules in
   `../edict-skill/SKILL.md`. Read `../edict-skill/roles/<role>.md`.
5. **Compile.** Follow `../edict-skill/schemas/directive.md` and
   `../edict-skill/schemas/directive.schema.json`. Use only the raw text and
   context JSON. Emit `BLOCKED: MISSING <field>. <what to supply>.` when a
   required field is ungrounded.
6. **Lint.** Save `.dictator/directive.json` and run
   `node <edict-skill-dir>/scripts/lint-directive.cjs --directive .dictator/directive.json --context .dictator/context.json --raw "<request>"`.
   Resolve failures before displaying anything. Checkpoint: exit 0.
7. **Persist and show.** Copy the passing directive to
   `.dictator/last-directive.json`. Render the preview Markdown from the schema,
   then append: `Preview only. No files changed. Run /edict-skill to execute.`
   Stop.

## Hard rules

- Lint before display; ungrounded paths or commands waste the human's review.
- Write only under `.dictator/`; source edits belong to an approved execution.
- Stop after the preview; execution is a separate `/edict-skill` run.
- Do not invoke another user-invoked skill; read the shared files directly so
  the invocation boundary stays intact.
- Reference environment variable names only; literal credentials leak into
  previews.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The preview looks approved, run it." | Preview never executes. The user runs `/edict-skill`. |
| "Lint is optional for a quick look." | Lint catches invented paths before the human reads the preview. |
| "I can gather context from memory." | Context comes from `gather-context.cjs` output only. |

## Red flags

- Source files changed by a preview run.
- Preview shown before lint exit 0.
- Directive absent from `.dictator/last-directive.json`.

## Verification

- `lint-directive.cjs` exit 0.
- Preview Markdown matches the saved `.dictator/directive.json`.
- `git status` shows no changes outside `.dictator/`.
