# whiplash

*Harsh commands. Decisive execution.*

![Iconic frame from Damien Chazelle's Whiplash (2014), the visual inspiration for this project.](assets/whiplash.png)

Whiplash is a **local-first coding instruction compiler and evaluation harness**.
It turns vague, underspecified coding requests into scoped, verifiable
directives, then measures against real test suites and real token bills,
whether directive clarity, context expansion, and skill injection actually
change outcomes.

---

## Why this exists

Vague requests (*"fix the checkout calculation"*, *"add pagination"*) force a
coding model to guess conventions or burn turns fixing mistakes. Meanwhile,
direct/commanding instructions are often *assumed* to beat soft phrasing, an
assumption that is rarely measured.

Whiplash tests both claims head-on. Across **180 measured trials** (10 tasks ×
A/B/C × skills OFF/ON × N=3, on deepseek-flash at off-peak pricing) it tracks
first-try pass rate, follow-up correction turns, out-of-scope edits (oos),
and billed token cost. No vibes.

---

## Execution & control flow

```text
[Task & Vague Request]
         │
         ▼
[Prompt Arm: A (raw) / B (compact) / C (expanded)]
         │
         ├─── skills = OFF ────────────────────────┐
         └─── skills = ON  (Overview/Rules/Steps) ─┤
                                                   ▼
                            [Cache (.cache) & Quota (.quota.json)]
                                                   │
                                                   ▼
                               [Coding Model (deepseek-flash)]
                                                   │
                                                   ▼
                               [Fixture Tests + Scope (oos) Check]
                                                   │
                                    ┌──────────────┴──────────────┐
                                    ▼                             ▼
                                  [Pass]                  [Fail & Turn < Max]
                                    │                             │
                                    ▼                             ▼
                            [Record Metrics]    [Feed Test/Error Output Back]
```

## Token & cost accounting boundary

```text
API Usage Block ──► billed_tokens = input_tokens + output_tokens
                     ├── cached_input_tokens  (subset / pricing tier)
                     └── reasoning_tokens     (subset of output; NOT re-added)

Local Layer     ──► local_tokens (injected skill/context text; non-billed)
                     system_tokens = billed_tokens + local_tokens
```

## What the 180-trial run showed

Across 180 trials (228 API calls, ~$0.36 total off-peak spend on
deepseek-flash, with v2-09 and v2-11 remaining spec-only):

- **100% final pass rate, oos = 0**: every arm and skill setting resolved
  every task within at most one follow-up turn, with zero out-of-scope edits.
- **Expanded (C) led first-try accuracy (80%)**: across 30 runs per arm per
  skill state, expanded hit 80% first-try (OFF and ON) vs 70% (OFF) / 67% (ON)
  for raw (A) and 70% (OFF) / 73% (ON) for compact (B).
- **Skills (ON) added cost without lifting first-try accuracy**: skills ON
  raised billed tokens on 8 of 10 tasks (e.g. v2-01: 1,614 → 4,893; v2-07:
  3,935 → 9,532) and lifted per-arm spend from $0.046 to $0.061 with no
  first-try gain.
- **N=3 filtered out N=1 noise**: single-trial swings (+33% on v2-02/v2-06,
  −33% on v2-12 in an earlier N=1 pass) largely washed out at N=3.

![First-try vs final pass rate by arm and skills state](docs/assets/first-try-vs-final.svg)

![Mean billed tokens per task: skills OFF vs ON](docs/assets/skills-token-delta.svg)

## Harness bugs caught & fixed during build-out

Building and staging the harness surfaced real measurement defects, each fixed
and covered by tests:

- **Reasoning-token double-counting**: `lib/token-model.cjs` records reasoning
  as a *subset* of output, never added a second time.
- **Unset `.env` price bug**: `lib/cost-model.cjs` keeps blank rates
  (Number('') === 0) null instead of reading them as $0.
- **Grader mapping & retry-turn count**: r.tokens extraction fixed, and
  follow-up turn counts recorded when a retry succeeds.
- **Disk-persisted quota & cache-aware spend**: .quota.json persists across
  turn processes; cache hits no longer record new spend.
- **Real skill injection**: `lib/skill-loader.cjs` injects actual skill
  sections (Overview, Process, Hard rules) under BENCH_SKILLS=1 and tracks
  them as local tokens.

## Benchmark standards

**What we used.** A 12-task fixture suite (10 measured) with hidden
acceptance/regression tests, three prompt arms plus a skills toggle, and a
SWE-bench-shaped adapter (`benchmark/adapters/swebench.cjs`).

**What else exists.** SWE-bench Verified (real GitHub issues, resolution rate),
Terminal-Bench (CLI/ops), Aider Polyglot (multi-language edits), LiveCodeBench
(contamination-free problems). The adapter is ready for SWE-bench; the external
suites have not been run live yet.

**Discovered.** Final pass 100% with one follow-up; expanded leads first-try on
convention-heavy tasks; skills add tokens without accuracy; reasoning is a
*subset* of output.

**Underestimated.** Token-accounting subtleties (reasoning/cached subsets, local
vs billed) and the silent no-op skills flag.

**Overestimated.** Skill injection as a win (N=1 +33% was noise) and
harsh/blunt tone alone driving gains.

**Proven right.** Structure + focus help first-try on hard tasks; one cheap
follow-up closes most gaps; measure-don't-trust-intuition caught two real bugs.

**Proven wrong.** "More context always helps" (wasted on easy tasks) and "skills
are a universal win" (net token overhead here).

## Scope & boundaries

Measured results cover one model (deepseek-flash), off-peak rate settings,
N=3 per cell across 10 fixture tasks (2 of 12 spec-only), and automated
test/scope grading rather than blinded human code review. `.env`, .cache/,
and .quota.json are gitignored; copy `.env.example` to `.env` before live
trials.

## Quick verification & deeper docs

```text
npm test
node scripts/validate-skills.cjs
node scripts/lint-tone.cjs
node scripts/lint-terms.cjs
node scripts/check-scope.cjs
node scripts/build-studio.cjs --check
```

- Full results, per-task tables & caveats, `docs/benchmark-results.md`
- Experimental protocol & hypotheses, `docs/benchmark-protocol.md`
- Running & adding tasks, `benchmark/README.md`
- Compiler & skill mechanics, `docs/technical-guide.md`
- Project boundaries, `SCOPE.md`

## License

MIT. See `LICENSE`.
