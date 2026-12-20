---
name: audit-project
description: Audit a project in security, accessibility, performance, dependencies-and-build or code-quality mode and validate findings with a fail-closed gate. Use when the user asks for an audit, review for risks, offline dependency check or quality findings. Do not use to auto-fix findings, execute target code or run network vulnerability lookups.
disable-model-invocation: true
---

# audit-project
Run a read-only audit and validate findings with `gate.cjs`.

## Overview

Run a read-only audit and write leads as findings. Findings follow
`schemas/findings.schema.json` and pass `scripts/gate.cjs`. Default mode is
guidance: it explains what to check and writes no audit files.

## When to use

- The user asks for a security, accessibility, performance,
  dependencies-and-build or code-quality audit.
- Dependency versions need an offline inventory plus the exact ecosystem audit
  command for the user to run.
- A previous audit baseline exists and unchanged files can be skipped.

## When not to use

- The user wants fixes applied: compile a builder directive from the findings.
- The user wants a live vulnerability database lookup: out of scope, offline
  only.
- The user wants runtime performance profiling: use `diagnose-bug` or an
  investigator directive.

## Process

1. PICK the audit mode. Match the request to `security`, `accessibility`,
   `performance`, `dependencies-and-build` or `code-quality`. When the request
   is general, use `guidance` and write no audit files.
2. CONFIRM the plan with advise.cjs first. For multi-agent audits, run
   `node skills/compile-directive/scripts/advise.cjs --directive <directive>`
   and get user approval for plan, agent count and questions. Estimates read
   `not measured` until measured data exists.
3. READ only. Do not execute target code. Inspect source, configuration,
   lockfiles and existing reports.
4. LIST locked dependency versions offline. List locked versions from lockfiles, then give the
   exact ecosystem command for the user to run, for example `npm audit` or
   `pip-audit`. Do not query a network service.
5. RECORD findings as leads. Treat every finding as a lead, not proof. Record id,
   severity, location, evidence, impact, fix, verdict and source (`script`,
   `agent` or `human`).
6. VERIFY with an agent that did not find the issue. The agent that verifies a finding is never the
   agent that found it. If the harness cannot spawn a second agent, say so and
   leave verdict `unverified`.
7. VALIDATE findings with gate.cjs. Write findings to a JSON file and run:

   ```text
   node scripts/gate.cjs --findings <findings.json> --root . --baseline .forge-kit/audit-baseline.json
   ```

   The gate fails closed on a missing, malformed or schema-invalid file.
   Checkpoint: exit 0.
8. RECORD the audit baseline. The gate records SHA-256 ids for referenced and audited files
   in `.forge-kit/audit-baseline.json` and reports unchanged files so later
   audits skip them.
9. REPORT results with sources. Separate confirmed, unverified and refuted leads; state which
   checks were run by script, agent or human.

## Hard rules

- Keep audits read-only by default; target code is never executed.
- Treat findings as leads; a verified verdict needs a named verifier that is
  not the finder.
- Fail closed: a malformed findings file blocks the gate.
- Stay offline; dependency checks list versions and hand the user the exact
  command.
- Write no audit files in guidance mode; answer with guidance only.

## Rationalizations

| Excuse | Rebuttal |
|---|---|
| "I found it, so I can verify it." | The verifier is never the finder. Mark it unverified or use a second agent. |
| "One quick npm audit is faster." | Shipped scripts make no network calls. Give the user the command. |
| "The finding has no line number, close enough." | Locations stay relative and precise; vague findings cannot be fixed. |

## Red flags

- Target code executed during a read-only audit.
- A verified finding with no verifier or with the finder as verifier.
- A gate run that passed a malformed file.
- Network calls from audit scripts.
- Findings without a source label.

## Verification

- Script-checked: `scripts/gate.cjs` exits 0 only for schema-valid findings;
  baseline hashes are written and matched; no network calls in shipped scripts.
- Agent/human labels: `verdict` and `source` record who found and who verified.
- Judgment: severity and impact are agent or human judgment until verified.
