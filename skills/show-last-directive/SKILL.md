---
name: show-last-directive
description: Print the most recent forge-kit directive from .forge-kit/last-directive.json as a readable preview. Use when the user runs /forge-kit:show-last-directive. Do not use to compile, edit, or execute work.
disable-model-invocation: true
---

# show-last-directive

## Overview

Read the persisted last directive and print it. This user-invoked skill is
read-only and never executes work.

## When to use

- The user runs `/forge-kit:show-last-directive`.
- They want to re-read the last compiled directive after compaction or edits.

## When not to use

- The user wants a new compile: use `/forge-kit:preview-directive` or `/forge-kit:compile-directive`.
- The user wants execution: use `/forge-kit:compile-directive` after approval.

## Process

1. **Read.** Load `.forge-kit/last-directive.json` from the repository root.
2. **Missing file.** If the file is absent, print:
   `No saved directive found. Run /forge-kit:compile-directive on the request first.` Stop.
3. **Validate.** Confirm JSON parses and `schema_version` is 1. On failure, print
   `BLOCKED: .forge-kit/last-directive.json is invalid. Re-run /forge-kit:compile-directive to regenerate it.`
4. **Render.** Format with the Preview rendering section of
   `../compile-directive/schemas/directive.md`. Print the Markdown verbatim.
5. **Stop.** Change no files and run no acceptance commands.

## Hard rules

- Read only `.forge-kit/last-directive.json`; the saved file is the audit copy,
  not model memory.
- Stop without executing; replaying work needs a fresh approval.
- Report a missing or invalid file instead of reconstructing it; a reconstructed
  directive can drift from what the human approved.
- Do not invoke another user-invoked skill; render from the saved JSON directly.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "I remember what the directive said." | Print the saved file. Memory drifts after compaction. |
| "The file is missing, I will rebuild it from context." | A rebuilt directive is not the approved copy. Report the missing file. |

## Red flags

- Output differs from `.forge-kit/last-directive.json`.
- Any source file modified.
- Any command executed besides reading the file.

## Verification

- Output is the Markdown rendering of `.forge-kit/last-directive.json`.
- `git status` shows no new changes.
