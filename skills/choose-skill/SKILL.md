---
name: choose-skill
description: Map the user's situation to the right forge-kit skill and explain why, with one-line outcomes for every skill. Use when the user is unsure which skill or command to run. Do not use to run the chosen skill yourself, compile directives or edit code.
disable-model-invocation: true
---

# choose-skill
Route the user situation to one skill and state why.

## Overview

A router. Read the situation, name the smallest skill that fits and state why.
List the skill and its command; the user invokes it. This skill never invokes
another user-invoked skill.

## When to use

- The user asks which skill, command or workflow to use.
- A request mixes design, building and verification and needs splitting.
- The user wants a one-line outcome list of installed skills.

## When not to use

- The user already named a skill or command: run that skill instead.
- The user wants the work done now: compile a directive with
  `/forge-kit:compile-directive`.
- The user asks a plain question: answer directly.

## Process

1. TRIAGE the situation. Decide whether it is design, compile, audit,
   testing, analytics, docs or housekeeping.
2. PICK one skill. Choose the smallest skill whose outcome matches. Use the
   table below. If the request needs two stages, name the first stage only and
   say what follows.
3. SHOW the reason. One sentence: what the skill produces and why the
   alternatives do not fit.
4. SHOW the invocation. Name the command or skill. Do not run it.
5. STOP. The user invokes the skill.

## Skill outcomes

| Skill | Invocation | One-line outcome |
|---|---|---|
| compile-directive | `/forge-kit:compile-directive` | Compile a request into a linted directive and run it after approval. |
| preview-directive | `/forge-kit:preview-directive` | Compile and show a directive without executing it. |
| show-last-directive | `/forge-kit:show-last-directive` | Reprint the last saved directive. |
| setup-project | `/forge-kit:setup-project` | Prepare a repository once: ignore `.forge-kit/` and check scripts. |
| design-ui-studio | `/forge-kit:design-ui-studio` | Choose visual direction and export `ui-spec.json` with optional tokens. |
| design-flow-studio | `/forge-kit:design-flow-studio` | Map screens, transitions, features and roles into `flow-spec.json`. |
| design-data-studio | `/forge-kit:design-data-studio` | Model entities, storage, API and non-functional needs into `data-spec.json`. |
| view-blueprint | `/forge-kit:view-blueprint` | Render the feature-by-layer overview and gap report. |
| embed-analytics | `/forge-kit:embed-analytics` | Produce a vendor-neutral `analytics-spec.json` tracking plan and dashboards. |
| audit-project | `/forge-kit:audit-project` | Run a read-only audit with fail-closed findings gate and baseline. |
| plan-tests | model-invoked | Turn acceptance and specs into `test-plan.json` with levels and reasons. |
| write-tests-first | model-invoked | Drive red, green, refactor with verifiable regression evidence. |
| diagnose-bug | model-invoked | Reproduce, minimize, hypothesize, instrument, fix and guard. |
| test-in-browser | model-invoked | Check UI states and viewports through the harness browser tool. |
| clarify-requirements | `/forge-kit:clarify-requirements` | Ask focused questions until requirements are testable. |
| write-adr | `/forge-kit:write-adr` | Record one architecture decision with context, options and consequences. |
| write-handoff | `/forge-kit:write-handoff` | Write a handoff note for the next session or engineer. |

## Routing rules

- New feature with UI, flow or data choices: run the matching studio first,
  then `view-blueprint`, then `/forge-kit:compile-directive` citing the specs.
- Bug with unknown cause: `diagnose-bug` or `compile-directive` with the
  investigator role.
- Bugfix ready to implement: `write-tests-first` inside a builder directive.
- Risk, dependency or quality question: `audit-project`.
- Unsure between two skills: pick the one that produces an artifact the other
  can consume, and name that handoff.

## Hard rules

- Never invoke another user-invoked skill; state the command and stop.
- Recommend one first skill, not a menu, unless the user asked for the full
  list.
- Give a reason with every recommendation; an unexplained choice is a guess.
- Route to the smallest skill that fits; extra ceremony costs time.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "I will run the skill to save a step." | The router names the skill. The user runs it. |
| "All skills look relevant, list them all." | Pick the first skill that produces a useful artifact and say what follows. |
| "The user will figure out the command." | Give the exact invocation from the table. |

## Red flags

- Invoking a user-invoked skill from this router.
- A recommendation with no reason.
- Listing the whole table when one skill fits.

## Verification

- Script-checked: `validate-skills.cjs` confirms anatomy and description.
- Human-confirmed: the user accepts the recommended skill.
- Judgment: fit between situation and skill is agent judgment.
