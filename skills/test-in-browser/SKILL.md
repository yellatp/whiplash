---
name: test-in-browser
description: Drive an application UI through whatever browser tool the harness provides and report evidence from screens, console and keyboard checks. Use when UI behavior needs a real browser check or a visual change needs verification. Do not use when no browser tool exists, to bundle a browser, or to make external network calls.
---

# test-in-browser
Test the UI through the harness browser tool when one exists.

## Overview

Instructions only. Use the harness browser tool when one exists; this skill
bundles no browser, installs nothing and makes no network call. If no browser
tool exists, say so and stop.

## When to use

- A UI change needs verification across viewport widths, states or keyboard
  navigation.
- A flow or studio export needs a real-browser check in the host harness.
- The user asks whether the page actually works, not just whether tests pass.

## When not to use

- The harness exposes no browser tool: report "not browser-tested" and stop.
- The user wants unit or integration tests: use `write-tests-first`.
- The user wants an audit report: use `audit-project`.

## Process

1. CHECK for a browser tool. Confirm a browser automation tool is available in this
   harness. If not, print `BLOCKED: MISSING browser tool. Supply a browser tool and re-run.`
   and stop. Report the UI as not browser-tested.
2. RUN the documented app start command. Use the command the project already documents to start
   the app, or load the offline HTML file directly. Do not install packages or
   call external services.
3. TEST each state. For each changed state, check normal, loading, empty,
   error and no-permission views that the flow spec names. Exit criterion:
   each state is observed or marked unreachable with a reason.
4. TEST each viewport width. Test the widths recorded in the directive or UI spec
   assumptions, for example 360px, 390px and 768px. Exit criterion: layout and
   controls stay usable at each width.
5. TEST keyboard and focus. Tab through controls, confirm visible focus
   and that every action is keyboard operable. Exit criterion: no focus trap
   and no mouse-only control.
6. RECORD evidence. Record screenshots when the tool supports them, plus
   console errors, failed requests and the exact steps. Label each result as
   browser-tool evidence, not script verification.
7. REPORT results with sources. State which views were browser-tested and which were not. Do not
   claim browser testing that did not run.

## Hard rules

- Bundle no browser and install nothing; use the harness tool only.
- Stop and report "not browser-tested" when no browser tool exists.
- Make no external network calls from shipped scripts or the studio pages.
- Record viewport widths and states actually checked; unrun checks stay
  unclaimed.
- Respect `prefers-reduced-motion` when checking motion.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "I will install Playwright to check one page." | This skill uses the harness tool only. No installs. |
| "The screenshot looked fine, so keyboard works." | Screenshots show pixels, not focus order. Tab through the controls. |
| "No browser tool, I will say it passed." | Report "not browser-tested". Unrun checks stay unclaimed. |

## Red flags

- A claim of browser testing with no tool output or screenshots.
- Package installs or browser downloads during the check.
- States or widths skipped without a reason.
- External requests from an offline studio page.

## Verification

- Script-checked: none for browser behavior; offline studio checks and
  `lint-tone.cjs` still apply to files.
- Browser-tool evidence: screenshots, console output and step logs from the
  harness tool, labelled as agent/tool evidence.
- Human-confirmed: the user accepts visual and interaction judgment.
