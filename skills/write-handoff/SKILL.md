---
name: write-handoff
description: Write a concise handoff note for the next session or engineer with current state, decisions, open questions and the exact next command. Use when work pauses, a session ends or another person takes over. Do not use to store secrets, promote lessons to memory or replace specs and ADRs.
disable-model-invocation: true
---

# write-handoff
Write a short handoff note for the next session or engineer.

## Overview

Write an explicit handoff document at `.forge-kit/handoff.md` so the next
session starts from facts, not memory reconstruction. The note points at
directives, reports, specs and ADRs instead of copying them.

## When to use

- The user pauses work or ends a session and wants a clean restart point.
- A teammate takes over a branch or mission.
- A mission stopped after a failed retry and needs a human decision.

## When not to use

- The user wants durable decisions recorded: use `write-adr`.
- The user wants a design spec: use the design studios.
- The note would store credentials or private keys: never write secrets.

## Process

1. READ current state. Read `git status`, the latest directive and report under
   `.forge-kit/`, open mission rows from `state.cjs resume`, and the gap report
   from `check-blueprint.cjs` when specs exist.
2. WRITE five blocks.
   - Goal: one sentence from the directive objective, with the directive id.
   - State: what is done, the last verified result and verify exit code.
   - Decisions: paths to ADRs and specs that govern the work.
   - Open questions: each with the decision the human must make.
   - Next command: one exact command to run next.
3. RECORD sources. Mark each line as script result, agent report or human
   note. Do not present an unverified finding as confirmed.
4. EDIT to under 40 lines. Target under 40 lines. Link to files with paths instead of
   pasting long content.
5. SAVE and SHOW the handoff. Save `.forge-kit/handoff.md`, show it to the user and
   name the file path. Change no other file.

## Hard rules

- Write one handoff file at `.forge-kit/handoff.md`; no source edits.
- Include no secrets or literal credentials; reference environment variable
  names only.
- Link to directives, reports, specs and ADRs; copy only what the next reader
  needs in one screen.
- Label every line with its source: script, agent or human.
- Record the next command as one exact line; a menu of options stalls restart.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "I will paste the whole report into the handoff." | Long notes go unread. Link the report and keep the state to a few lines. |
| "The next session can reconstruct context." | Reconstruction drifts. Write the state, decisions and next command down. |
| "One open question is obvious from the branch." | Name the question and the decision the human must make. |

## Red flags

- A handoff with no next command.
- Unlabeled claims presented as verified.
- Secrets, tokens or private keys in the note.
- Specs or reports edited from this skill.

## Verification

- Script-checked: `validate-skills.cjs` confirms anatomy and description;
  `lint-tone.cjs` applies to prose; no shipped script network calls.
- Human-confirmed: the next session confirms the state and next command.
- Judgment: whether the note captures what matters is human judgment.
