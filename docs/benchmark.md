# Benchmark

A controlled, repeatable experiment that measures whether Whiplash's
instruction optimization improves task success, reduces follow-up correction
turns, and lowers billed cost across different types of coding work and
ambiguity levels, without double-counting tokens.

## What it measures

Three prompt arms plus an orthogonal skills flag, run against identical tasks
and repository snapshots:

| Arm | Prompt | Skills |
|---|---|---|
| A: raw | the vague/hesitant request, untouched | no |
| B: compact | a tight, imperative Whiplash directive | no |
| C: expanded | a Whiplash directive plus extra context | no |
| skills flag | orthogonal toggle | injected operational skill |

The A/B/C ablation answers "structure + focus vs extra wording"; the skills
flag answers "do prebuilt skills help" without a six-way matrix.

## Execution & control flow

```text
vague / raw request
        │
        ▼
   prompt arm ── A raw ── B compact ── C expanded
        │              │
        │              └─ optional: + skills injection (local tokens)
        ▼
   cache check ────── hit? reuse saved response (no API call, no spend)
        │ miss
        ▼
   batch quota check ── exceeded? stop (calls / $ caps persist on disk)
        │
        ▼
   coding model (deepseek-flash, off-peak)
        │
        ▼
   run acceptance + regression tests ── grade scope (git diff, out-of-scope)
        │
        ├─ pass ───────────────────────────► log metrics
        └─ fail & follow-ups remain ───────► feed test/error back ──► retry
                                              (bounded: max_follow_up_turns)
```

## Token & cost accounting

```text
billed API tokens  = input + output
                       │        └─ output already INCLUDES reasoning
                       └─ cached is a SUBSET of input (cheaper rate)

reasoning  ── reported separately, never added again  (no double-count)
cached     ── reported separately, never added again
local      ── skill/spec/context we inject ── NOT billed

total system tokens = input + output + local
cost                 = input·rate + cached·rate + output·rate   (only when priced)
```

## Layout

```text
benchmark/
├── README.md               this document
├── tasks.jsonl             12 tasks (10 with real fixtures, 2 spec-only)
├── grade-benchmark.cjs     fail-closed grader (raw metrics, then composite)
├── runner.cjs              orchestration: isolate -> drive -> test -> record
├── render-charts.cjs       renders docs/assets/*.svg from measured data
├── adapters/
│   └── swebench.cjs        maps SWE-bench-shaped results into Whiplash scoring
├── drivers/
│   ├── openai.cjs          real agent driver (token/cost/retry/cache)
│   └── mock.cjs            deterministic fake (plumbing proof only)
├── lib/                    token-model, cost-model, cache, quota, skill-loader
├── fixtures/               11 seeded-bug repos with hidden/regression tests
├── tests/                  unit tests for grader, drivers, models
├── work/                   git-ignored isolated working copies
├── results/                git-ignored run records
└── .cache/ .quota.json     git-ignored cache and batch-persistent quota state
```

## Running it

```text
# one trial (arm C, expanded, skills on)
node benchmark/runner.cjs --task v2-01 --arm C --skills \
  --driver "node drivers/openai.cjs" --fixture benchmark/fixtures/checkout

# grade the recorded runs
node benchmark/grade-benchmark.cjs --results benchmark/results/runs.json
```

The driver is the pluggable agent: any CLI that reads a prompt on stdin and
edits the repository. A real run swaps `drivers/mock.cjs` for a driver that
invokes an actual coding agent and reports real token usage.

## Metrics and scoring

Raw metrics are reported first and are the source of truth:

- pass rate (final), first-try pass rate, accuracy mean/median,
- token mean/median/min/max, system tokens, billed tokens,
- correction turns mean/median, execution time mean/median,
- out-of-scope files mean/median, cost mean (when configured).

The composite is a labeled product score, documented below, and never hides
correctness or scope problems:

```text
composite = 0.6 * quality + 0.25 * efficiency + 0.15 * reliability

quality    = weighted accuracy:
             0.5 * acceptance + 0.2 * regression + 0.2 * blind code quality
             + 0.1 * scope adherence
efficiency = 100 * (best_group_billed_tokens / group_billed_tokens)
reliability = 100 * (best_rel / group_rel), where
             group_rel = 1 + mean(correction_turns) + mean(out_of_scope_files)
```

Guardrail: an arm whose accuracy is below the raw baseline is flagged even if
its composite is high. Composite is null when token telemetry is absent.

## Results

Measured: 10 tasks x A/B/C x skills off/on x N=3 = 180 trials, 228 calls,
~$0.36 off-peak spend on deepseek-flash. Full numbers in
`docs/benchmark-results.md`; the two key charts:

![First-try pass rate by arm and skills state](assets/first-try-vs-final.svg)

![Mean billed tokens per task: skills OFF vs ON](assets/skills-token-delta.svg)

## Benchmark standards

### What we used

- A custom 12-task fixture suite (10 measured) with seeded bugs and hidden
  acceptance/regression tests.
- Three prompt arms (raw / compact / expanded) plus a skills toggle.
- A SWE-bench-shaped adapter (`adapters/swebench.cjs`) to map external results
  into the same scoring.

### What else exists

| Benchmark | What it tests | Adaptation for Whiplash |
|---|---|---|
| SWE-bench Verified | real GitHub issues resolved as patches + tests | `adapters/swebench.cjs`; sample a fixed subset and run the arms |
| Terminal-Bench | end-to-end CLI, build, env and ops tasks | complements application-management and database tasks |
| Aider Polyglot | multi-language code edits against test suites | reuse its task format for cross-language arms |
| LiveCodeBench | contamination-free coding problems | optional stress test; less aligned with app-building skills |

### What the project discovered

- Final pass hits 100% with at most one follow-up; out-of-scope edits zero.
- Expanded (C) leads first-try (80% vs 70%) on convention-heavy tasks.
- Skills ON adds billed tokens on 8 of 10 tasks without a first-try gain.
- Reasoning tokens are a *subset* of output, not additive, the single most
  important accounting fact.

### Underestimated

- Token accounting subtleties: reasoning/cached subsets, local vs billed.
- The silent no-op skills flag, a false equivalence that compared identical
  prompts.
- How much a single trial can flip a cell: N=1 swings of ±33 points.

### Overestimated

- Skill injection as a win, the N=1 +33% signal was noise at N=3.
- That harsh/blunt tone alone drives gains; structure and focus do, tone does
  not obviously add beyond them.

### Proven right

- Structure + focus improve first-try success on hard tasks.
- One cheap follow-up turn closes almost every remaining gap.
- Measure-don't-trust-intuition: the harness caught two real accounting bugs.

### Proven wrong

- "More context always helps", wasted on easy tasks, where every arm ties.
- "Skills are a universal win", net token overhead on this model and suite.

## Honesty rules

- Results come only from real runs.
- Raw measurements are published beside any composite.
- No number is claimed that was not measured.
