# Whiplash benchmark: v2

A controlled, repeatable experiment measuring whether Whiplash's instruction
optimization improves task success, reduces follow-up correction turns, and
lowers billed cost across different types of coding work and ambiguity levels,
while staying within tight free/low-cost quotas and never double-counting
tokens.

Status: **measured**. 180 trials (10 tasks x A/B/C x skills off/on x N=3),
228 calls, ~$0.36 off-peak spend on deepseek-flash. Full numbers and the
benchmark-standards summary live in `docs/benchmark-results.md` and
`docs/benchmark.md`.

![First-try pass rate by arm and skills state](../docs/assets/first-try-vs-final.svg)

![Mean billed tokens per task: skills OFF vs ON](../docs/assets/skills-token-delta.svg)

## Arms (A/B/C prompt-length ablation) + skills flag

The primary comparison is prompt length and focus, not politeness:

| Arm | Prompt |
|---|---|
| A: raw | the task's original vague/hesitant request, no rewrite |
| B: compact | a tight imperative Whiplash directive |
| C: expanded | a Whiplash directive with extra explanatory context |

A fourth, orthogonal flag, **skills**: toggles whether the matching
operational skill is loaded (its token cost tracked as local, non-billed).
This keeps the skills question answerable without a six-way matrix: the
ablation of A/B/C answers "structure + focus vs extra wording", and the skills
flag answers "do prebuilt skills help".

## Token buckets and cost (no double-counting)

`lib/token-model.cjs` enforces the rule that avoids the classic double-count:

- **input**: API prompt tokens.
- **cached**: API cached prompt tokens (a *subset* of input, billed cheaper).
- **output**: API completion tokens, **which already include reasoning**.
- **reasoning**: reasoning/thinking tokens (a *subset* of output, reported for
  analysis, never added again).
- **local**: Whiplash's own skill/context/spec tokens (a char/4 estimate,
  explicitly not API-billed).

Totals:

```text
billed_api_tokens   = input + output
total_system_tokens = input + output + local
```

`lib/cost-model.cjs` estimates billed USD only when pricing is configured in
`.env` (BENCH_PRICE_*_PER_1M). Unset pricing reports `cost_configured: false`
and a null cost, never a fabricated number. Free/zero-cost runs (mock or local
drivers) are marked explicitly.

## Follow-up turns

The runner runs a bounded correction loop (default 2 follow-ups). After the
first driver run, it runs acceptance + regression tests; if either fails, it
feeds concise test/error output back to the driver and retries. It records:

- `first_try_passed`, did the first attempt pass, before any feedback.
- `correction_turns`, how many follow-ups were used.
- `acceptance_passed` / `regression_passed`, final pass state.

First-try pass rate and final pass rate are reported separately; a high final
pass rate with many correction turns is not the same as a high first-try rate.

## Caching, quotas and pacing

- **Cache** (`lib/cache.cjs`): every driver response, token usage, diff and
  test outcome is keyed by SHA-256 of (base URL + model + turn + prompt + file
  contents + feedback) under `benchmark/.cache/` (gitignored). Re-grading or
  re-analyzing never re-spends an API call.
- **Quota** (`lib/quota.cjs`): hard caps on total calls (BENCH_MAX_CALLS,
  default 20) and billed spend (BENCH_MAX_SPEND_USD, default $0.50), minimum
  delay between calls (BENCH_RATE_MS, default 1000), and exponential retry
  backoff on 429/5xx (BENCH_RETRY_MAX, default 3).

## Scoring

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

## Task suite (12 tasks, 6 categories)

`tasks.jsonl` holds the v2 pilot suite mixing vague and specific prompts. Ten
of the twelve tasks now have real matching fixtures (seeded bug + hidden/
regression tests); two remain spec-only and are not yet measurable:

| # | Category | Vague/Specific | Fixture |
|---|---|---|---|
| v2-01 | bug-fixing | vague, checkout rounding/tax order | checkout |
| v2-02 | bug-fixing | specific, off-by-one date boundary | datefilter |
| v2-03 | feature | vague, add pagination | paginate |
| v2-04 | feature | specific, input validation | paginatev |
| v2-05 | refactoring | vague, dedupe pricing | dedup |
| v2-06 | refactoring | specific, coupled config loader | config |
| v2-07 | api-query | vague, slow search, empty filters | search |
| v2-08 | api-query | specific, add schema field | schema |
| v2-09 | testing | vague, add tests (SPEC, no fixture) |, |
| v2-10 | debugging | vague, flaky concurrency | conc |
| v2-11 | ui-formatting | vague, empty state (SPEC, no fixture) |, |
| v2-12 | architecture | specific, wire helper | helper |

Eleven fixtures ship under `fixtures/` (checkout, datefilter, paginate,
paginatev, dedup, config, search, schema, conc, helper, orders).

## Running

```text
# one trial (arm B, compact, skills off)
node benchmark/runner.cjs --task v2-01 --arm B \
  --driver "node drivers/openai.cjs" --fixture benchmark/fixtures/checkout

# grade the recorded runs
node benchmark/grade-benchmark.cjs --results benchmark/results/runs.json
```

Secrets and pricing live in `benchmark/.env` (gitignored); see
`benchmark/.env.example` for the schema.
