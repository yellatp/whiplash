# Benchmark Results

Whiplash is an empirical study, not a claim of universal token/cost savings.
This file records every real run, the bugs the harness caught, and what the
numbers do and do not show. Model: DeepSeek deepseek-flash (off-peak pricing).
Every number below is measured from live API runs; no value is synthetic.

## Executive summary

Three questions drove this benchmark. Three measured answers:

**1. Does rewriting/expanding a vague prompt make the final solution better?**

Final pass reached 100% for every arm once a single bounded follow-up turn was
allowed. The difference shows in *first-try* pass rate: expanded (C) hit 80%
first-try vs 70% for raw (A) and compact (B) across the 10-task suite. On
convention-heavy tasks (v2-02 date boundary, v2-06 config loader) the gap was
larger; on trivial tasks all arms were equal. Expansion helps first-try on
hard, convention-inference tasks and is neutral overhead elsewhere.

**2. Does a prompt compiler save cost?**

Not automatically. The skills flag raised billed tokens on 8 of 10 tasks and
raised per-arm cost from $0.046 to $0.061 with essentially flat first-try
accuracy (A 70%→67%, B 70%→73%, C 80%→80%). Expanded (C) also cost more per
run than compact (B) to buy its higher first-try rate. A single bounded
follow-up turn already closed the remaining failures for pennies, so the
cheapest reliable path on this model was compact + one follow-up, not more
up-front context.

**3. Does it save build time?**

Mixed and trade-off dependent. Expanded (C) saved follow-up turns on some
tasks (reducing back-and-forth), while taking longer per trial (~16.2s vs
~12.6s compact, ~13.7s raw in the 36-trial run) from larger reasoning/output
volume. If retries are expensive or slow, expansion pays for itself; if they
are cheap (as here), it does not.

## Method

- Arms A/B/C: raw / compact / expanded, plus an orthogonal --skills flag.
- Bounded follow-up loop (max 1) feeding test/error output back; first-try pass
  tracked separately from final pass.
- Token accounting without double-counting: billed = input + output; reasoning
  is a subset of output; cached is a subset of input; local skill/context
  tokens tracked separately (not billed).
- Cost from off-peak deepseek-flash pricing (input $0.15/M, cached $0.003/M,
  output $0.6/M); peak is 2x.
- Isolated git work copy per trial; scope enforcement via `git diff`; out-of-
  scope edits tracked.

## Full pilot: 4 tasks, N=3, skills off (36 trials)

```text
group      runs  acc   first-try  final  turns  time_ms  oos   billedTok  systemTok  savings  cost
raw        12    100   50         100    0.5    13732.7  0    3161.5      3529.8     0%       $0.0016
compact    12    100   50         100    0.5    12608.4  0    2867.3      3203.7     9.3%     $0.0014
expanded   12    100   75         100    0.25   16242.3  0    3467.6      3759.3     -9.7%    $0.0018
```

Per-task first-try (first / trials) and follow-up turns:

```text
task   A            B            C
v2-01  3/3 turns=0  3/3 turns=0  3/3 turns=0
v2-03  0/3 turns=3  0/3 turns=3  3/3 turns=0
v2-05  3/3 turns=0  3/3 turns=0  3/3 turns=0
v2-06  0/3 turns=3  0/3 turns=3  0/3 turns=3
```

Expanded (C) was the only arm to solve pagination first-try 3/3. Follow-ups
clustered on the two harder tasks (v2-03, v2-06), not uniformly.

## Skills on/off: 10 tasks, N=3 (180 trials, 228 calls, $0.36)

Aggregate first-try (30 runs per arm per skills state; final pass 100% everywhere):

```text
skills OFF: A 70%  B 70%  C 80%
skills ON:  A 67%  B 73%  C 80%
```

Per-task first-try and mean billed tokens, OFF vs ON:

```text
task     OFF ft   ON ft   delta   OFF tok   ON tok   OFF cost  ON cost
v2-01      100%     89%   -11%      1614     4893   $0.0074  $0.0226
v2-02       11%     11%    +0%      3339     2333   $0.0170  $0.0116
v2-03       33%     33%    +0%      3070     3754   $0.0132  $0.0133
v2-04      100%    100%    +0%      5345     5327   $0.0275  $0.0253
v2-05      100%    100%    +0%       450      948   $0.0013  $0.0018
v2-06        0%     11%   +11%      7426     5628   $0.0351  $0.0220
v2-07      100%    100%    +0%      3935     9532   $0.0197  $0.0481
v2-08       89%     89%    +0%      2065     3948   $0.0095  $0.0174
v2-10      100%    100%    +0%      5144     6603   $0.0258  $0.0318
v2-12      100%    100%    +0%       621     1094   $0.0022  $0.0026
```

**Reading: the N=1 skills signal was noise.** The +33% apparent wins on v2-02
and v2-06 shrank to +0%/+11%, and the -33% drop on v2-12 vanished (100% vs
100%) once each cell had 3 trials. The stable signal is the opposite of the
N=1 impression: skill injection adds billed tokens on 8 of 10 tasks (often ~2x,
e.g. v2-01 1614→4893, v2-07 3935→9532) with no commensurate first-try gain.
On this model and suite, the skills flag is a net cost, not a benefit.

## v2-06 uniform turn-1 failure: diagnosed

v2-06 (config loader) needed a follow-up on nearly every trial across all arms.
The hidden test asserts cfg.port === 8080 (number), but first-attempt
implementations returned "8080" (string). The prompt says "separate the loader
behind a clean interface with defaults" and never states port must be numeric,
that convention lives only in the hidden test. The follow-up loop is what
rescues it: turn-2 feedback reveals the exact string-vs-number assertion and
the model adds coercion. This is a genuinely hard task, not a prompt defect,
and it is why first-try and final pass diverge so sharply there.

## Bugs caught and fixed during the build

These are the systems-discipline findings, documented so others avoid them:

1. **Reasoning tokens double-counted**: DeepSeek reports reasoning as a subset
   of completion_tokens, not additive; the v1 grader summed input + output +
   thinking, inflating every number.
2. **Number('') === 0**: an empty `.env` price parsed as "$0, configured,
   free" instead of "unconfigured".
3. **.map(billedApiTokens) passed whole run objects**: read `undefined +
   undefined = 0`.
4. **Follow-up count stuck at 0 on a successful retry**: recorded only on the
   failure branch.
5. **Quota caps were per-process**: the driver is a fresh process per turn, so
   call/spend counters reset and the 20-call / $0.50 caps never accumulated.
   Fixed with disk-persisted state.
6. **Cached replays re-recorded spend**: a cache hit still counted against the
   spend cap.
7. **Skills flag was a silent no-op**: it set an env var and cache key but
   injected no skill content; "skills on/off" compared identical prompts.

## What is not claimed

- No conclusion about which arm wins on accuracy: final pass was 100% for every
  arm, and the only accuracy signal (first-try rate) differs by task.
- N=3 per task-arm-skills cell is still small; per-task swings of one trial
  move a cell 33 points. Tight confidence intervals need higher N or a paired
  bootstrap (not yet run).
- One model (deepseek-flash), off-peak pricing, 10 of 12 tasks measurable
  (v2-09 add-tests and v2-11 UI empty-state are spec-only, no fixture).
- Code quality was auto-derived (pass=1 / fail=0.5), not blinded human review.

## What's next

- **Reproduce**: see `benchmark/README.md` for the run command. Set pricing and
  quota in `benchmark/.env` (copy `.env.example`); artifacts (.cache/,
  .quota.json, work/, results/) stay gitignored.
- **Add a fixture**: create `benchmark/fixtures/<name>/` with a seeded bug +
  `npm test`, then add a row to `benchmark/tasks.jsonl`.
- **Paired bootstrap CIs**: local analysis on saved run logs, zero extra API
  calls, to put uncertainty bounds on the skills token-overhead finding.
- **Broader models**: the N=3 result is deepseek-flash-specific; re-run on a
  stronger model before generalizing.
- **v2-02 and v2-06**: inspect why 8 of 9 trials needed a follow-up, whether
  the fixture/prompt lacks an essential clue or genuinely tests post-failure
  debugging.

## Benchmark standards

### What we used vs what else exists

We ran a **custom 12-task fixture suite** (10 measured) with seeded bugs and
hidden acceptance/regression tests, across three prompt arms plus a skills
toggle. A **SWE-bench-shaped adapter** (`benchmark/adapters/swebench.cjs`) maps
external results into the same scoring.

What else exists and how each adapts: **SWE-bench Verified** (real GitHub
issues, resolution rate), **Terminal-Bench** (CLI/ops), **Aider Polyglot**
(multi-language edits), **LiveCodeBench** (contamination-free problems). None
has been run against a live model yet; the adapter is ready for SWE-bench.

### Discovered / underestimated / overestimated

- **Discovered**: final pass 100% with one follow-up; expanded leads first-try
  (80% vs 70%); skills add tokens without accuracy; reasoning is a *subset* of
  output (not additive).
- **Underestimated**: token-accounting subtleties (reasoning/cached subsets,
  local vs billed) and the silent no-op skills flag, a false equivalence.
- **Overestimated**: skill injection as a win (N=1 +33% was noise) and
  harsh/blunt tone alone driving gains.
- **Proven right**: structure + focus help first-try on hard tasks; one cheap
  follow-up closes most gaps; measure-don't-trust-intuition caught two real bugs.
- **Proven wrong**: "more context always helps" (wasted on easy tasks) and
  "skills are a universal win" (net token overhead here).
