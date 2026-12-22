---
name: preview-directive
description: Compile a coding request into an whiplash directive and show the preview without executing it. Use when the user runs /whiplash:preview-directive. Do not use to execute work or answer general questions.
disable-model-invocation: true
---

# preview-directive
Compile one directive and show it without executing.

## Overview

Compile and show. This user-invoked skill runs the same grounding and lint gates
as the core compiler, saves the directive, and stops before execution. It reads
the shared model-invoked files in `../compile-directive/` directly and never invokes
another user-invoked skill.

## When to use

- The user runs `/whiplash:preview-directive <request>`.
- They want to inspect a directive or estimate scope before running it.

## When not to use

- The user wants execution: direct them to `/whiplash:compile-directive`.
- Questions, discussion, or single named edits: answer or show the one-line
  command directly.
- Messages starting with `//raw`: strip the token and one space, show the
  remainder verbatim, and stop.

## Process

1. TRIAGE the raw bypass. If the message starts with `//raw`, show the remainder
   verbatim and stop.
2. TRIAGE the request. For a question or single named edit, show "No directive needed"
   plus the direct answer or one-line edit and stop.
3. GATHER context. Run `node <whiplash-dir>/scripts/gather-context.cjs "<request>"`
   and save stdout to `.whiplash/context.json` (where `<whiplash-dir>` is the
   folder holding `compile-directive/SKILL.md`).
4. PICK the role. Pick `investigator`, `qa` or `builder` using the rules in
   `../compile-directive/SKILL.md`. Read `../compile-directive/roles/<role>.md`.
5. COMPILE one directive. Follow `../compile-directive/schemas/directive.md` and
   `../compile-directive/schemas/directive.schema.json`. Use only the raw text and
   context JSON. Emit `BLOCKED: MISSING <field>. Supply <field> and re-run.` when a
   required field is ungrounded.
6. VALIDATE the directive. Save `.whiplash/directive.json` and run
   `node <whiplash-dir>/scripts/lint-directive.cjs --directive .whiplash/directive.json --context .whiplash/context.json --raw "<request>"`.
   Resolve failures before displaying anything. Checkpoint: exit 0.
7. SHOW the directive. Copy the passing directive to
   `.whiplash/last-directive.json`. Render the preview Markdown from the schema,
   then append: `Preview only. No files changed. Run /whiplash:compile-directive to execute.`
   Stop.

## Hard rules

- Lint before display; ungrounded paths or commands waste the human's review.
- Write only under `.whiplash/`; source edits belong to an approved execution.
- Stop after the preview; execution is a separate `/whiplash:compile-directive` run.
- Do not invoke another user-invoked skill; read the shared files directly so
  the invocation boundary stays intact.
- Reference environment variable names only; literal credentials leak into
  previews.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The preview looks approved, run it." | Preview never executes. The user runs `/whiplash:compile-directive`. |
| "Lint is optional for a quick look." | Lint catches invented paths before the human reads the preview. |
| "I can gather context from memory." | Context comes from `gather-context.cjs` output only. |

## Red flags

- Source files changed by a preview run.
- Preview shown before lint exit 0.
- Directive absent from `.whiplash/last-directive.json`.

## Verification

- `lint-directive.cjs` exit 0.
- Preview Markdown matches the saved `.whiplash/directive.json`.
- `git status` shows no changes outside `.whiplash/`.
