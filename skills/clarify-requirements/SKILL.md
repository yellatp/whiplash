---
name: clarify-requirements
description: Ask focused questions until a vague request becomes testable - goal, scope, out of scope, success check and unknowns. Use when the user wants to flesh out requirements before a compile or design choice. Do not use to compile a directive, write code or run a full interview for a clear request.
disable-model-invocation: true
---

# clarify-requirements
Ask one question at a time until the request is testable.

## Overview

Turn a vague ask into testable requirements without guessing. Ask one question
at a time, attach a proposed default, and stop when the outcome can be written
in one sentence with a binary check.

## When to use

- The request has two or more incompatible readings.
- Acceptance is unclear and a compile would produce BLOCKED.
- The user asks to grill, interview or refine the requirements.

## When not to use

- The request names a file, action and expected result: compile it directly.
- The user wants a directive now: `/forge-kit:compile-directive` asks at most
  one question.
- The user wants design choices made visually: open the matching design studio.

## Process

1. WRITE the goal restatement. Write the goal in one sentence and a confidence number (0 to
   100) for predicting the user's next three answers. Exit criterion: the user
   sees the restatement.
2. LIST requirement gaps. Record only what blocks a testable requirement: scope,
   out-of-scope, success check, constraints with reasons, unknowns.
3. ASK one question. Attach a proposed default and the reason for it. Wait
   for the answer; do not batch questions.
4. UPDATE the brief with answers. Update the one-sentence goal and gap list after each
   answer. Stop when confidence is high or the user says enough.
5. WRITE the brief. Output goal, scope in, scope out, acceptance checks,
   assumptions and open questions. Mark each item as user-stated or proposed.
6. ROUTE to the next skill or command. Suggest `/forge-kit:compile-directive` with the brief, or the
   matching design studio when a visual or data choice is open.

## Hard rules

- Ask one question at a time; batched questions get shallow answers.
- Attach a proposed default to every question; an open blank slows the user.
- Mark proposed defaults as assumptions; proposals are not user facts.
- Stop when the goal is one sentence with a binary check; extra questions cost
  attention.
- Refuse to run in a non-interactive host; tell the user to invoke the compile
  directly with their assumptions.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "I will ask all six questions at once." | Batched questions invite partial answers. Ask one, wait, fold back. |
| "The default is obvious, no need to label it." | Unlabeled defaults become invented requirements. Mark them as assumptions. |
| "One more question cannot hurt." | Extra questions cost attention. Stop when the check is binary. |

## Red flags

- More than one question in a turn.
- Questions with no proposed default.
- Proposals presented as user-stated facts.
- Running in a host with no user to answer.

## Verification

- Script-checked: `validate-skills.cjs` confirms anatomy and description.
- Human-confirmed: the user accepts the brief and its assumptions.
- Judgment: question quality is agent judgment; the user confirms the brief.
