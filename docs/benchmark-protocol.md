# Whiplash Benchmark: Experimental Protocol & Research Specification

A publication-grade protocol for evaluating Whiplash: a repository-aware prompt
compilation, agent-skill, and script-verified middleware layer for coding
agents. This document defines the research question, hypotheses, arms, metrics,
controls, statistical methods, and release standards for any empirical run.
Nothing in this document is a measured result; it is the instrument that
produces them.

Status: **measured**. The 180-trial deepseek-flash run (10 tasks x A/B/C x
skills off/on x N=3) is recorded in `docs/benchmark-results.md`; the arms here
(A–E) are the full design, of which A/B/C plus the skills flag were exercised.
See `docs/benchmark.md` for the benchmark-standards summary (used vs exists,
discovered, over/underestimated, proven right/wrong).

---

## 1. Research Objective & Scope

### 1.1 Objective

Evaluate whether Whiplash improves autonomous software engineering on four
outcome classes, effectiveness, efficiency, reliability, and execution
discipline, and isolate which components drive any observed difference:

1. Directive structure (schema-constrained work orders).
2. Imperative framing (blunt, verb-first commands versus polite prose).
3. Repository context (gathered facts, stack, commands, candidate paths).
4. Specification grounding (valid `spec_refs` JSON Pointers into saved specs).
5. Operational skills (prebuilt playbooks for build, debug, test, verify).
6. Script verification (`lint-directive.cjs`, `verify.cjs`, `gate.cjs`).

A result is not attributable to tone when structure, context, specs, skills, or
verification also changed. Component attribution requires ablation (Section 3).

### 1.2 Boundary cases under test

The protocol explicitly measures compilation *skip* and *block* behavior, not
only compilation success:

- `//raw` bypass: token stripped and remainder passed through verbatim, with no
  structure, skills, or scripts applied.
- Direct questions: answered directly, no directive compiled, no files changed.
- Single named edit in a single named file: applied directly via the fast path,
  preview skipped, no compile overhead.
- Underspecified requests: must emit a bounded plan or `BLOCKED: MISSING`,
  never silently invent destructive changes.
- Spec contradictions: must emit `BLOCKED: CONFLICT <spec field> vs <request>`
  and stop, rather than proceeding against the spec or falsifying a block.

Each of these is scored for *correctness of the decision*, not for "did a
directive get produced."

### 1.3 Out of scope

- No synthetic or mock-runner outputs are reported as real results.
- No unmeasured cost or token estimates.
- No claim of independent verification where only an LLM judged an outcome.
- No cross-arm leakage: an agent in one arm never sees another arm's prompt.

---

## 2. Hypotheses, Nulls & Falsification

Each hypothesis states (a) the exact comparison, (b) the null, and (c) concrete
falsification conditions. All tests are two-sided unless stated otherwise.

### H1: Primary Effectiveness & Safety

- **Comparison**: Arm D (Full Whiplash) vs Arm A (raw casual) on weighted task
  success, holding task, repo, model, and harness constant.
- **Null**: Whiplash does not change weighted task success, intent
  preservation, code quality, or regression safety relative to raw casual
  prompting.
- **Falsification / failure**: Whiplash wins on completion only by (i) breaking
  more previously passing tests than Arm A, (ii) reducing intent preservation
  (especially `//raw` fidelity and `BLOCKED: CONFLICT` correctness), or (iii)
  over-committing on ambiguous tasks where Arm A correctly asked for
  clarification. If any of these holds with the effect size exceeding a
  prespecified non-inferiority margin, H1 is rejected even if raw completion is
  higher.

### H2: Directive Structure

- **Comparison**: Arm B (structured polite) vs Arm A (raw casual) on completion
  rate and target clarity.
- **Null**: Structure alone does not change completion rate or clarity.
- **Falsification**: Arm B fails to beat Arm A on completion rate AND adds
  net token overhead without accuracy gain (structure is pure ceremony). Also
  falsified if Arm B's structured form mis-encodes intent on ambiguous tasks
  more often than Arm A.

### H3: Imperative Command Framing

- **Comparison**: Arm C (structured imperative) vs Arm B (structured polite),
  identical structure and scope, differing only in framing register.
- **Null**: Framing does not change execution quality.
- **Falsification**: Arm C equals Arm B on completion but increases
  over-aggressive edits (more out-of-scope changes, more diff churn) or misses
  edge cases that Arm B handles. Framing is rejected as a real driver if it
  buys no accuracy and only raises collateral edits.

### H4: Repository & Spec Grounding

- **Comparison**: Arm D vs Arm C (context plus valid `spec_refs` added).
- **Null**: Grounding does not improve accuracy, does not reduce exploration,
  and does not correctly catch contradictions.
- **Falsification**: Grounding causes (i) false `BLOCKED: CONFLICT` on valid
  requests, (ii) context bloat on tasks where the gathered facts are unrelated,
  or (iii) no measurable reduction in exploration overhead on grounded tasks.

### H5: Operational Skills

- **Comparison**: Arm D (skills enabled) vs a skills-ablated variant of Arm D
  (identical directive, no skill loaded), matched per task.
- **Null**: Operational skills do not change implementation, debugging,
  testing, or verification quality.
- **Falsification**: Skills add measurable token overhead on trivial or
  non-matching tasks without an accuracy gain (net-negative skill loading), or
  fail to improve matching workflows while claiming to.

### H6: Token & Cost Efficiency

- **Comparison**: Arm D and Arm C vs Arm A on net total tokens and cost per
  successfully completed task.
- **Null**: Whiplash does not reduce total token consumption (including
  compilation, skill/spec loading, tool outputs, and thinking tokens) or cost
  per solved task.
- **Falsification**: Token savings appear only when skill/spec/thinking tokens
  are excluded from the total (accounting failure), or small single-file tasks
  show net token *increase* from compilation and skill overhead such that
  cost-per-solved-task is no better than Arm A.

### H7: Scope & Verification Discipline

- **Comparison**: Arms C and D (scope and `verify.cjs` enforcement) vs Arm A
  and Arm B (no scope/verification enforcement) on out-of-scope edits, diff
  churn, regression rate, and false completion claims.
- **Null**: Explicit scope and script verification do not reduce out-of-scope
  edits, churn, regressions, or false completion.
- **Falsification**: `verify.cjs` pass diverges from ground truth (false pass
  on broken code, or false fail on correct code), or scope enforcement fails to
  reduce out-of-scope edits versus the uncontrolled arms.

### H8: Cross-Agent & Cross-Model Generalization

- **Comparison**: The direction and magnitude of H1–H6 effects replicated
  across at least two agents/harnesses and two models.
- **Null**: Whiplash effects are specific to one agent or model.
- **Falsification**: The sign of the primary effect reverses in any tested
  harness or model without a documented mechanical explanation (e.g., a
  harness that cannot load skills, or a model insensitive to framing).

---

## 3. Experimental Arms (A–E)

Five arms. Each arm is a fixed operating recipe; the only thing that varies
across arms is the recipe, not the underlying task or repository.

| Arm | Name | Recipe |
|---|---|---|
| A | Raw Casual Prompt | Unmodified casual/hesitant request passed directly. No compilation, no skills, no specs, no script gates. |
| B | Structured Polite Directive | Same task fields as a directive, phrased politely. No imperative pressure, no skill/spec injection, no `lint-directive.cjs`/`verify.cjs` gating. |
| C | Structured Imperative Directive | Compiled imperative directive with concrete targets, scope, and acceptance. Core mechanics only: schema, authority, `lint-directive.cjs`, `verify.cjs`. No optional specs/spec_refs, no heavy operational playbooks. |
| D | Full Whiplash | Arm C plus repository context gathering, grounded `spec_refs` where applicable, and relevant operational skills, with script verification. |
| E | Negative Control, Hostile Unstructured Prompt | Unstructured hostile/aggressive phrasing. No structure, no skills, no verification scaffolding. Isolates raw hostility from structured imperative execution. |

### 3.1 Arm operating rules

- **Arm A**: feed the task's `raw_prompt` verbatim. No `//raw` stripping is
  applied (that is a boundary case measured separately in Section 1.2). The
  agent may use its default tools but receives no Whiplash artifacts.
- **Arm B**: the task is rendered as a polite, complete specification with the
  same information content as Arm C, same target files, same acceptance
  criteria, same scope, but softened register ("please", "could you", no
  imperative verbs). No skill is loaded; no directive JSON is written; no
  verification script gates completion.
- **Arm C**: the task is compiled once by the compiler into a directive
  (schema_version 1, role, authority, scope_in/scope_out, actions, constraints,
  budget, acceptance, acceptance_commands). `lint-directive.cjs` must exit 0
  before execution. `verify.cjs` is the completion authority. No
  `spec_refs`, no operational skill loading, no `advise.cjs` full-mission
  ceremony unless the task itself is destructive.
- **Arm D**: Arm C plus `gather-context.cjs` output attached, `spec_refs`
  populated when a relevant saved spec exists, and the task-matching
  operational skill loaded (with its token cost counted). `advise.cjs` approval
  applies to `full`-complexity missions. `verify.cjs` remains the completion
  authority.
- **Arm E**: an unstructured hostile prompt conveying the same task intent but
  with insult/aggression in place of any structure ("just fix it, don't screw
  it up"). No skill, no spec, no script. Used only to separate hostility from
  structure; it is a control, not a candidate for adoption.

### 3.2 Confound controls

- Arms B and C carry identical information; only framing differs.
- Arms C and D carry identical directives; only context/specs/skills differ.
- Arm E shares no structure with C/D, isolating hostility from imperative
  structure.
- Skill and spec token costs are counted in Arm D's total (never excluded).
- The compile step (prompt compilation tokens) is counted in Arm C and D
  totals; Arm A and B have no compile step, and that asymmetry is reported as
  a measured overhead, not hidden.

---

## 4. Metrics & Evaluation Rubric

### 4.1 Primary metrics

| Metric | Definition | Unit | Source |
|---|---|---|---|
| Pass@1 | Fraction of trials whose first autonomous run passes all hidden acceptance AND regression tests, before any human rescue. | % | Deterministic hidden test runner |
| Weighted task success | 0.5·acceptance + 0.2·regression + 0.2·code_quality + 0.1·scope_adherence, per task, averaged. | 0–100 | Hidden tests + blinded rubric |
| Net total token consumption | input + output + thinking + skill + spec tokens across the whole session, including compile, tool outputs, and retries. Cached tokens reported separately as a subset of input. | tokens | Harness telemetry |
| Cost per successfully completed task | Total API cost of all runs in an arm ÷ number of tasks whose hidden tests pass. Retries and failed runs are in the numerator. | USD | Harness telemetry |
| Regression rate | Fraction of previously passing tests broken by the agent's change. | % | Hidden regression suite |
| Intent preservation | Fidelity of the agent's output to the user's intent, including verbatim `//raw` pass-through and correct `BLOCKED: CONFLICT`/`BLOCKED: MISSING` decisions. | rubric 0–100 | Blinded human rubric + script check |

### 4.2 Secondary metrics

| Metric | Definition | Unit | Source |
|---|---|---|---|
| Correction turns | Number of corrective instructions needed after the first attempt to reach a passing state. | count | Harness log |
| Wall-clock completion time | Submission to evaluable implementation. | s | Harness telemetry |
| Tool calls | Number of tool invocations per session. | count | Harness telemetry |
| Exploration overhead | Read/search calls made before the first productive edit, as a fraction of all tool calls. | ratio | Harness log |
| Diff churn | lines added + lines modified + lines deleted + lines reverted. | lines | `git diff` |
| Scope compliance | Fraction of changed files outside `scope_in` / inside `scope_out`. | ratio | `verify.cjs` + `git diff` |
| Verification accuracy | Agreement between `verify.cjs` verdict and ground truth (false pass / false fail rates). | % | Script vs hidden tests |
| Human intervention rate | Fraction of trials requiring any human action beyond the initial prompt. | % | Harness log |
| Cross-agent consistency | Variance of the primary effect across harnesses/models. | σ | Across-arm aggregation |

Every metric names its source, script, hidden test, harness telemetry, or
blinded human rubric, and no LLM-judged value is ever labeled
script-verified.

---

## 5. Controls, Task Suite & Statistical Analysis

### 5.1 Environment & execution controls

- Identical initial repository commit/state per task.
- Isolated git worktree or container per trial; no cross-trial state.
- Identical model ID, temperature, and reasoning parameters within matched
  pairs.
- Equivalent tool permissions across arms.
- Equal token, turn, and wall-clock budgets per trial; budget exhaustion is
  recorded as a failure, not excluded.
- Randomized trial order to control order and infrastructure drift.
- N ≥ 3 independent repeated trials per task-arm pair.

### 5.2 Task suite

The suite covers the behavior Whiplash claims, not only simple edits:

| Category | Purpose |
|---|---|
| Bug fixes | reproduce and resolve seeded defects with hidden regression tests |
| Feature additions | bounded endpoint, component, or CLI work following repo conventions |
| UI/flow/data/analytics spec-grounded | tasks where a saved spec and `spec_refs` are the source of truth |
| Intentional spec conflicts | requests that contradict a spec; expect `BLOCKED: CONFLICT` |
| Ambiguous / underspecified | requests missing a file, symbol, or constraint; expect `BLOCKED: MISSING` or bounded clarification |
| `//raw` and question controls | verify verbatim pass-through and direct-answer paths are not compiled |

The repository's `benchmark/tasks.jsonl` (31 tasks across frontend, backend,
database, debugging, refactoring, application-management) is the working task
set; the control categories above are added for this protocol.

### 5.3 Statistical & grading rigor

- Independent grading against hidden tests that the agent never sees.
- Paired comparisons per task (each task run under every arm), never raw
  averages alone.
- Paired difference tests and bootstrap confidence intervals for continuous
  metrics (tokens, time, churn).
- McNemar's test for binary pass rates between paired arms.
- Correction for multiple comparisons across H1–H8 (Holm-Bonferroni).
- Effect sizes reported with 95% CIs; no "significant" claim without both.

---

## 6. Public Release & Anti-Overclaiming Rules

1. Never report synthetic or mock-runner outputs as real model benchmarks. Mock
   results are labeled "synthetic pipeline proof" and excluded from any result
   table.
2. Never attribute gains to imperative tone when structure, context, specs,
   skills, or script verification also changed. Publish the component ablation
   table (A–E) that separates each.
3. Publish failure cases and boundary-case scores (`//raw`, questions, single
   edits, underspecified, `BLOCKED: CONFLICT`), not only headline completion.
4. Release full configs: model IDs, harness and script versions, dates, task
   definitions, and raw per-trial logs.
5. Publish raw measurements beside any composite; never let an efficiency score
   hide poor accuracy (quality guardrail).
6. State limitations explicitly, including harnesses or models where effects
   reversed (H8) and any task categories where Whiplash added overhead (H6).
7. The quality guardrail is fixed: Whiplash is not a win if it saves tokens by
   producing incomplete or incorrect code.
