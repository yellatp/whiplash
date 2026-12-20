---
name: edict-skill-setup
description: Prepare a repository for edict-skill by ignoring .dictator/, checking git state, and confirming the bundled scripts run. Use when the user runs /edict-skill-setup. Do not use to compile, preview, or execute coding requests.
disable-model-invocation: true
---

# edict-skill-setup

## Overview

One-time, idempotent repository setup for the edict-skill compiler. It edits
only `.gitignore`, verifies the scripts, and reports the detected stack and
commands.

## When to use

- The user runs `/edict-skill-setup`.
- A repository has never run edict-skill and needs `.dictator/` ignored.

## When not to use

- The user wants a directive compiled or executed: direct them to
  `/edict-skill` or `/edict-skill-preview`.
- The directory is not a git repository: report the blocker and stop.

## Process

1. **Find the root.** Run `git rev-parse --show-toplevel`. If it fails, print
   `BLOCKED: no git repository. Run git init or switch to a git repository.`
   and stop.
2. **Ignore artifacts.** Read `.gitignore` at the root. If `.dictator/` is
   absent, append it once, preserving existing lines. Create the file when it
   does not exist. Checkpoint: `.dictator/` appears exactly once.
3. **Gather facts.** Run
   `node <edict-skill-dir>/scripts/gather-context.cjs "setup check"` and parse
   the JSON. Checkpoint: valid JSON with `project_id` and `commands`.
4. **Check scripts.** Confirm `--help` exits 0 for
   `<edict-skill-dir>/scripts/gather-context.cjs`,
   `lint-directive.cjs`, `verify.cjs`, `advise.cjs` and `state.cjs`.
5. **Report.** Print the repository root, `project_id`, detected test command
   (or `not detected`), `.dictator/` ignore status and the next command:
   `/edict-skill <request>`.
6. **Stop.** Commit nothing; the human decides when to commit.

## Hard rules

- Edit only `.gitignore`; setup leaves source and configuration untouched.
- Append `.dictator/` only when absent; duplicate ignore lines make the diff
  noisy.
- Stop without compiling or executing a request; setup is preparation only.
- Commit nothing; the human owns git history.
- Do not invoke another user-invoked skill; run the scripts directly.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "The repo already has a .gitignore entry somewhere." | Check exact lines. Missing `.dictator/` lets artifacts enter commits. |
| "I will also reformat .gitignore." | Setup changes one line. Propose other edits separately. |
| "Setup can run one quick compile to test." | Setup checks `--help` and context only. Compilation is a separate request. |

## Red flags

- Changes outside `.gitignore`.
- Duplicate `.dictator/` lines after a second run.
- A commit created by setup.

## Verification

- `.dictator/` appears once in `.gitignore`.
- `gather-context.cjs` prints valid JSON and all five scripts exit 0 for `--help`.
- `git status` shows at most a `.gitignore` change.
