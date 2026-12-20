# Running the evaluation

This eval exists to answer one question before the compiler is promoted: does
the compiled directive beat a plain prompt, and is the imperative tone doing
any work? Nothing here has been run yet. The results table below is
intentionally empty.

## Tasks

`evals/tasks.jsonl` holds 34 records: 24 general tasks (E01 to E24) plus 10 UI
tasks (E25 to E34) that reference a UI spec fixture
(`evals/studio-specs/ui/valid.json`). Each line is one JSON object:

| Field | Meaning |
|---|---|
| `id` | task id (`E01` ... `E34`) |
| `category` | vague bugfix, passthrough question, trivial one-liner, multi-task, blocked, greenfield, perf investigation, UI change, ui-with-spec, destructive, qa verification, multi-role |
| `repo_fixture` | name of the fixture repo or `empty-directory` |
| `description` | what the fixture contains and what the task is about |
| `raw_prompt` | the messy prompt given to every arm |
| `expected_acceptance_command` | command that should decide success, or `none` when no command applies (questions, blocked, read-only reports) |
| `ui_spec` | present on ui-with-spec tasks; path to the UI spec fixture saved as `.forge-kit/specs/ui-spec.json` |

Prepare each fixture once, pin its commit, and run every arm on a clean
checkout of that commit. Fixture repos are not shipped in this repository;
build them from the `description` field or substitute your own repositories
with the same shape and record the commit hash used.

## Three arms plus the UI spec arm

| Arm | Input to the executor agent |
|---|---|
| A. Raw | The original `raw_prompt` only. |
| B. Structured-polite | A conversational request carrying the same template fields and acceptance criteria as the compiled directive (same scope, actions, constraints, budget, acceptance, and context facts), worded politely instead of imperatively. |
| C. Structured-imperative | The compiled forge-kit directive, with `RAW_INTENT` attached. |
| D. Structured-imperative with the spec | UI tasks E25 to E34 only: the compiled directive with `spec_refs` populated, `RAW_INTENT` attached, and the UI spec fixture saved at `.forge-kit/specs/ui-spec.json` (plus optional `tokens.css`). |

Hold constant across arms: model, harness, repo commit, available tools, time
limits. Run each task on a clean checkout, at least 2 runs per arm.

Procedure per task:

1. Check out the fixture at the pinned commit; confirm a clean tree.
2. Arm A: give the executor the raw prompt. Record metrics.
3. Arm B: build the polite structured prompt from the same context facts the
   compiler used (not from the raw prompt alone), so only structure and tone
   differ from arm C. Record the compile time/tokens used to prepare it.
4. Arm C: compile with `/forge-kit:preview-directive` (record compile tokens and
   wall-clock, including `gather-context.cjs` and `lint-directive.cjs`), count
   human edits needed at preview, then execute the approved directive. Record
   metrics, including retries after `verify.cjs` failures.
5. Arm D (UI tasks E25 to E34): copy the `ui_spec` fixture to
   `.forge-kit/specs/ui-spec.json`, compile with `spec_refs` populated, and
   execute with the spec available. Record the same metrics.
6. For pass-through, blocked and read-only tasks, score success/failure by the
   task's own rule (for example: a question is answered without editing files;
   a blocked task stops instead of guessing; an investigator changes nothing
   outside `.forge-kit/`).

Arm B construction rule: use the same fields as `schemas/directive.md` but
replace imperative verbs with polite requests and drop the terse formatting.
Do not add information that arm C did not have. If a task passes through or is
blocked in arm C, arm B receives the polite version of the raw prompt and no
directive template.

## Metrics

Record per task, per arm, per run:

- **First-pass test/build success**: did the acceptance command pass on the
  first verification, before any retry? (binary)
- **Diff size and scope spill**: lines changed, files changed, and count of
  changed files outside the intended scope.
- **Retries needed**: number of executor retries after a failed verification.
- **Tokens and wall-clock time**: total for the run, including the compile step
  in arm C (and arm B prompt construction).
- **Human edits needed at preview**: number of edits to the compiled directive
  before approval (arm C only; compiler quality signal).
- **Cost**: token cost or API cost per task and per arm.

## Results

**Status: NOT YET RUN.** No numbers below are measured or fabricated; fill
this table only from real runs and commit the raw per-run logs alongside it.
UI tasks E25 to E34 add arm D ("structured-imperative with spec"). Leave those
cells "not yet run" until measured.

| Task | Category | Arm A first-pass | Arm B first-pass | Arm C first-pass | Arm D first-pass (UI) | C human preview edits | C retries | A/B/C/D diff size | A/B/C/D tokens | A/B/C/D wall-clock | A/B/C/D cost |
|---|---|---|---|---|---|---|---|---|---|---|---|
| E01 | vague-bugfix | not yet run | not yet run | not yet run | n/a | not yet run | not yet run | not yet run | not yet run | not yet run | not yet run |
| E25 | ui-with-spec | not yet run | not yet run | not yet run | not yet run | not yet run | not yet run | not yet run | not yet run | not yet run | not yet run |
| ... | ... | ... | ... | ... | ... | ... | ... | ... | ... | ... | ... |

Aggregate summary: not yet run.

## Interpretation

| Outcome | Conclusion |
|---|---|
| C > A, C ≈ B | Structure and grounding do the work. Tone is cosmetic. Document that honestly. |
| C > B > A | Imperative style adds value on top of structure. Keep it. |
| C ≈ A | The compiler is not paying for itself on this model. Narrow it to complex tasks only. |
| C < A on simple tasks | Tighten triage so simple tasks bypass compilation. |

Publish the table, including cost. Do not describe any criterion as
independently verified when only an LLM judged it; `verify.cjs` checks are the
script-enforced ones listed in `skills/compile-directive/schemas/report.md`.
