---
name: setup-project
description: Prepare a repository for whiplash by ignoring .whiplash/, checking git state, and confirming the bundled scripts run. Use when the user runs /whiplash:setup-project. Do not use to compile, preview, or execute coding requests.
disable-model-invocation: true
---

# setup-project
Prepare the repository once for whiplash.

## Overview

One-time, idempotent repository setup for the whiplash compiler. It edits
only `.gitignore`, verifies the scripts, and reports the detected stack and
commands.

## When to use

- The user runs `/whiplash:setup-project`.
- A repository has never run whiplash and needs `.whiplash/` ignored.

## When not to use

- The user wants a directive compiled or executed: direct them to
  `/whiplash:compile-directive` or `/whiplash:preview-directive`.
- The directory is not a git repository: report the blocker and stop.

## Process

1. IDENTIFY the repository root. Run `git rev-parse --show-toplevel`. If it fails, print
   `BLOCKED: MISSING git repository. Supply a git repository and re-run.`
   and stop.
2. UPDATE .gitignore. Read `.gitignore` at the root. If `.whiplash/` is
   absent, append it once, preserving existing lines. Create the file when it
   does not exist. Checkpoint: `.whiplash/` appears exactly once.
3. GATHER context. Run
   `node <whiplash-dir>/scripts/gather-context.cjs "setup check"` and parse
   the JSON. Checkpoint: valid JSON with `project_id` and `commands`.
4. VALIDATE script help. Confirm `--help` exits 0 for
   `<whiplash-dir>/scripts/gather-context.cjs`,
   `lint-directive.cjs`, `verify.cjs`, `advise.cjs` and `state.cjs`.
5. REPORT results with sources. Print the repository root, `project_id`, detected test command
   (or `not detected`), `.whiplash/` ignore status and the next command:
   `/whiplash:compile-directive <request>`.
6. STOP. Commit nothing; the human decides when to commit.

## Hard rules

- Edit only `.gitignore`; setup leaves source and configuration untouched.
- Append `.whiplash/` only when absent; duplicate ignore lines make the diff
  noisy.
- Stop without compiling or executing a request; setup is preparation only.
- Commit nothing; the human owns git history.
- Do not invoke another user-invoked skill; run the scripts directly.
- Never edit outside the effective scope, and never edit SCOPE.md except through an approved row in `docs/scope-log.md` (reason: scope is a contract).

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The repo already has a .gitignore entry somewhere." | Check exact lines. Missing `.whiplash/` lets artifacts enter commits. |
| "I will also reformat .gitignore." | Setup changes one line. Propose other edits separately. |
| "Setup can run one quick compile to test." | Setup checks `--help` and context only. Compilation is a separate request. |

## Red flags

- Changes outside `.gitignore`.
- Duplicate `.whiplash/` lines after a second run.
- A commit created by setup.

## Verification

- `.whiplash/` appears once in `.gitignore`.
- `gather-context.cjs` prints valid JSON and all five scripts exit 0 for `--help`.
- `git status` shows at most a `.gitignore` change.
