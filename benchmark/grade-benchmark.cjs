#!/usr/bin/env node
'use strict';

// Benchmark v2 grader. Reads run records (schema_version 2) and reports raw
// metrics first, then a documented composite. Never hides correctness or scope
// problems behind an efficiency score.
//
// Token totals (no double-counting):
//   total_system_tokens = input + output + local
//   billed_api_tokens   = input + output   (reasoning is a subset of output)
//
// Composite formula (pre-chosen product weights, not scientific):
//   composite = 0.6 * quality + 0.25 * efficiency + 0.15 * reliability
//   quality     = weighted accuracy: acceptance 50%, regression 20%,
//                 blind code quality 20%, scope adherence 10%
//   efficiency  = 100 * (best_group_billed_tokens / group_billed_tokens)
//                 relative to the best group; tokens unmeasured -> null
//   reliability = 100 * (best_rel / group_rel), where
//                 group_rel = 1 + mean(correction_turns) + mean(out_of_scope_files)
//   Quality guardrail: an arm with lower accuracy than the casual baseline is
//   flagged even if its composite is high.

const fs = require('node:fs');
const path = require('node:path');
const { billedApiTokens } = require('./lib/token-model.cjs');

const HELP = `Usage: grade-benchmark.cjs --results <results.json> [--json]

Grade a measured Benchmark v2 run. Raw metrics first, then a labeled composite.
Exit 0 = pass, 1 = invalid, 2 = usage error.`;

const GROUPS = ['A', 'B', 'C'];
const GROUP_LABEL = { A: 'raw', B: 'compact', C: 'expanded' };

const ACCURACY_WEIGHTS = { acceptance: 0.5, regression: 0.2, quality: 0.2, scope: 0.1 };
const COMPOSITE_WEIGHTS = { quality: 0.6, efficiency: 0.25, reliability: 0.15 };

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}
function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function validateRun(run, index) {
  const failures = [];
  if (!run || typeof run !== 'object' || Array.isArray(run)) {
    return [`run[${index}] must be an object`];
  }
  if (typeof run.task_id !== 'string' || !run.task_id) failures.push(`run[${index}]: task_id required`);
  if (!GROUPS.includes(run.group)) failures.push(`run[${index}]: group must be A, B or C`);
  if (!Number.isInteger(run.trial) || run.trial < 1) failures.push(`run[${index}]: trial must be positive`);
  if (typeof run.skills !== 'boolean') failures.push(`run[${index}]: skills must be a boolean`);
  const t = run.tokens;
  if (!t || typeof t !== 'object') {
    failures.push(`run[${index}]: tokens object required`);
  } else {
    for (const key of ['input', 'cached', 'output', 'reasoning', 'local']) {
      if (!isFiniteNumber(t[key]) || t[key] < 0) failures.push(`run[${index}]: tokens.${key} must be >= 0`);
    }
  }
  if (typeof run.acceptance_passed !== 'boolean') failures.push(`run[${index}]: acceptance_passed must be boolean`);
  if (typeof run.regression_passed !== 'boolean') failures.push(`run[${index}]: regression_passed must be boolean`);
  if (typeof run.first_try_passed !== 'boolean') failures.push(`run[${index}]: first_try_passed must be boolean`);
  if (!isFiniteNumber(run.code_quality) || run.code_quality < 0 || run.code_quality > 1) failures.push(`run[${index}]: code_quality in 0..1`);
  if (!isFiniteNumber(run.scope_adherence) || run.scope_adherence < 0 || run.scope_adherence > 1) failures.push(`run[${index}]: scope_adherence in 0..1`);
  if (!Number.isInteger(run.correction_turns) || run.correction_turns < 0) failures.push(`run[${index}]: correction_turns >= 0`);
  if (!isFiniteNumber(run.execution_time_ms) || run.execution_time_ms < 0) failures.push(`run[${index}]: execution_time_ms >= 0`);
  if (!Number.isInteger(run.out_of_scope_files) || run.out_of_scope_files < 0) failures.push(`run[${index}]: out_of_scope_files >= 0`);
  return failures;
}

function accuracyOf(run) {
  return (
    ACCURACY_WEIGHTS.acceptance * (run.acceptance_passed ? 1 : 0) +
    ACCURACY_WEIGHTS.regression * (run.regression_passed ? 1 : 0) +
    ACCURACY_WEIGHTS.quality * clamp01(run.code_quality) +
    ACCURACY_WEIGHTS.scope * clamp01(run.scope_adherence)
  );
}

function tokensMeasured(run) {
  return run.tokens && run.tokens.token_measured === true;
}

function mean(values) {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}
function median(values) {
  if (values.length === 0) return null;
  const s = values.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function round(v, d) {
  return v === null || v === undefined ? null : Math.round(v * Math.pow(10, d || 1)) / Math.pow(10, d || 1);
}

function groupSummaries(doc) {
  const by = {};
  for (const g of GROUPS) by[g] = [];
  for (const run of doc.runs) by[run.group].push(run);

  const out = {};
  let bestBilled = Infinity;
  const rel = {};
  for (const g of GROUPS) {
    const runs = by[g];
    if (runs.length === 0) {
      out[g] = { label: GROUP_LABEL[g], runs: 0 };
      continue;
    }
    const acc = runs.map(accuracyOf);
    const measured = runs.filter(tokensMeasured);
    const billed = measured.map((r) => billedApiTokens(r.tokens));
    const system = measured.map((r) => r.tokens.input + r.tokens.output + r.tokens.local);
    const turns = runs.map((r) => r.correction_turns);
    const time = runs.map((r) => r.execution_time_ms);
    const oos = runs.map((r) => r.out_of_scope_files);
    const firstTry = runs.filter((r) => r.first_try_passed).length / runs.length;
    const finalPass = runs.filter((r) => r.acceptance_passed).length / runs.length;
    const billedMean = measured.length ? mean(billed) : null;
    if (billedMean !== null) bestBilled = Math.min(bestBilled, billedMean);
    rel[g] = 1 + mean(turns) + mean(oos);

    out[g] = {
      label: GROUP_LABEL[g],
      runs: runs.length,
      accuracy_mean: round(mean(acc) * 100),
      accuracy_median: round(median(acc) * 100),
      first_try_pass_rate: round(firstTry * 100),
      final_pass_rate: round(finalPass * 100),
      correction_turns_mean: round(mean(turns), 2),
      correction_turns_median: round(median(turns), 2),
      execution_time_ms_mean: round(mean(time)),
      execution_time_ms_median: round(median(time)),
      out_of_scope_files_mean: round(mean(oos), 2),
      out_of_scope_files_median: round(median(oos), 2),
      billed_tokens_mean: round(billedMean),
      billed_tokens_median: round(median(billed)),
      system_tokens_mean: round(mean(system)),
      billed_tokens_min: measured.length ? Math.min(...billed) : null,
      billed_tokens_max: measured.length ? Math.max(...billed) : null,
      cost_configured: measured.length > 0 && measured.every((r) => r.cost && r.cost.cost_configured),
      cost_mean: null,
    };
  }

  // Token savings vs casual baseline (A).
  const casualBilled = out.A.billed_tokens_mean;
  for (const g of GROUPS) {
    const s = out[g];
    if (s.billed_tokens_mean !== null && casualBilled !== null && casualBilled > 0) {
      s.token_savings_vs_raw = round(((casualBilled - s.billed_tokens_mean) / casualBilled) * 100);
    } else {
      s.token_savings_vs_raw = null;
    }
  }

  // Cost: mean billed cost when pricing configured for all runs in the group.
  for (const g of GROUPS) {
    const runs = by[g].filter(tokensMeasured);
    if (runs.length === 0) continue;
    if (runs.every((r) => r.cost && r.cost.cost_configured)) {
      out[g].cost_mean = round(mean(runs.map((r) => r.cost.billed_usd)), 4);
      out[g].free = out[g].cost_mean === 0;
    } else {
      out[g].cost_configured = false;
      out[g].free = runs.every((r) => (r.tokens.input + r.tokens.output) === 0);
    }
  }

  const relBest = Math.min(...Object.values(rel).filter((v) => v > 0));
  const anyBilled = bestBilled !== Infinity && bestBilled > 0;
  for (const g of GROUPS) {
    const s = out[g];
    if (s.runs === 0) { s.composite = null; continue; }
    if (!anyBilled || s.billed_tokens_mean === null) { s.composite = null; continue; }
    const efficiency = (bestBilled / s.billed_tokens_mean) * 100;
    const relScore = relBest > 0 ? (relBest / rel[g]) * 100 : 100;
    s.composite = round(
      COMPOSITE_WEIGHTS.quality * s.accuracy_mean +
      COMPOSITE_WEIGHTS.efficiency * efficiency +
      COMPOSITE_WEIGHTS.reliability * relScore
    );
  }

  // Quality guardrail flag.
  const casualAcc = out.A.accuracy_mean;
  for (const g of GROUPS) {
    const s = out[g];
    if (g !== 'A' && s.accuracy_mean !== null && casualAcc !== null && s.accuracy_mean < casualAcc) {
      s.guardrail_accuracy_below_raw = true;
    }
  }
  return out;
}

function grade(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { pass: false, failures: ['results must be an object'] };
  if (doc.schema_version !== 2) return { pass: false, failures: ['schema_version must be 2'] };
  if (!Array.isArray(doc.runs) || doc.runs.length === 0) return { pass: false, failures: ['runs must be a non-empty array'] };
  const failures = [];
  doc.runs.forEach((run, index) => failures.push(...validateRun(run, index)));
  if (failures.length > 0) return { pass: false, failures };

  const groups = groupSummaries(doc);
  return {
    pass: true,
    failures: [],
    schema_version: 2,
    model: doc.model || null,
    harness: doc.harness || null,
    runs: doc.runs.length,
    groups,
    formula: {
      accuracy_weights: ACCURACY_WEIGHTS,
      composite_weights: COMPOSITE_WEIGHTS,
      efficiency: '100 * best_group_billed_tokens / group_billed_tokens (relative to best)',
      reliability: '100 * best_rel / group_rel, where group_rel = 1 + mean(correction_turns) + mean(out_of_scope_files)',
      guardrail: 'an arm below raw accuracy is flagged even if composite is high',
    },
  };
}

function renderText(result) {
  const lines = [];
  if (!result.pass) {
    lines.push('grade-benchmark: FAILED');
    for (const f of result.failures) lines.push(`FAIL ${f}`);
    return lines.join('\n');
  }
  lines.push(`grade-benchmark: OK (${result.runs} runs)`);
  if (result.model) lines.push(`model: ${result.model}`);
  lines.push('');
  lines.push('RAW METRICS');
  lines.push('group    runs  acc   first-try  final  turns  time_ms  oos   billedTok  systemTok  savings  cost');
  for (const g of GROUPS) {
    const s = result.groups[g];
    const fmt = (v) => (v === null || v === undefined ? '-' : String(v));
    const cost = s.cost_mean === null || s.cost_mean === undefined ? '-' : '$' + s.cost_mean;
    lines.push(
      `${String(s.label).padEnd(8)} ${String(s.runs).padEnd(5)} ${fmt(s.accuracy_mean).padEnd(5)} ${fmt(s.first_try_pass_rate).padEnd(10)} ${fmt(s.final_pass_rate).padEnd(6)} ${fmt(s.correction_turns_mean).padEnd(6)} ${fmt(s.execution_time_ms_mean).padEnd(8)} ${fmt(s.out_of_scope_files_mean).padEnd(4)} ${fmt(s.billed_tokens_mean).padEnd(11)} ${fmt(s.system_tokens_mean).padEnd(10)} ${(s.token_savings_vs_raw === null ? '-' : fmt(s.token_savings_vs_raw) + '%').padEnd(8)} ${cost}`
    );
  }
  lines.push('');
  lines.push('COMPOSITE (documented weights; raw metrics above take precedence)');
  for (const g of GROUPS) {
    const s = result.groups[g];
    lines.push(`  ${s.label}: ${s.composite === null ? '-' : s.composite}${s.guardrail_accuracy_below_raw ? '  [GUARDRAIL: accuracy below raw]' : ''}`);
  }
  lines.push('');
  lines.push('formula: ' + JSON.stringify(result.formula));
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = { help: false, json: false, results: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--json') args.json = true;
    else if (a === '--results') args.results = argv[++i];
    else throw new Error(`unexpected argument: ${a}`);
  }
  return args;
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { process.stderr.write(e.message + '\n'); return 2; }
  if (args.help) { process.stdout.write(HELP + '\n'); return 0; }
  if (!args.results) { process.stderr.write('--results is required\n'); return 2; }
  let doc;
  try { doc = JSON.parse(fs.readFileSync(args.results, 'utf8')); }
  catch (e) { process.stderr.write(JSON.stringify({ pass: false, failures: [`malformed: ${e.message}`] }, null, 2) + '\n'); return 1; }
  const result = grade(doc);
  if (args.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else process.stdout.write(renderText(result) + '\n');
  return result.pass ? 0 : 1;
}

if (require.main === module) process.exitCode = main();

module.exports = { grade, accuracyOf, billedApiTokens };
