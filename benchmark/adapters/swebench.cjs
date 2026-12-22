#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

const HELP = `Usage: swebench-adapter.cjs --results <swebench-results.json> [--json]

Translate SWE-bench-style instance results into Whiplash benchmark scoring so
the same run can be compared under both systems.

SWE-bench measures one thing: resolution rate (the fraction of instances whose
patch passes every FAIL_TO_PASS and PASS_TO_PASS test). Whiplash measures
weighted accuracy (acceptance 50%, regression 20%, quality 20%, scope 10%)
plus token efficiency and reliability.

Mapping:
  - FAIL_TO_PASS all pass   -> acceptance_passed
  - PASS_TO_PASS all pass   -> regression_passed
  - resolved                -> acceptance_passed AND regression_passed
  - pass_at_1               -> resolved (SWE-bench has no correction loop)

When a record carries fail_to_pass/pass_to_pass counts they are used to split
acceptance from regression; otherwise both fall back to the resolved flag and
the two dimensions are collapsed (which is what SWE-bench itself does).

Quality and scope are optional. When absent they are not fabricated: the
adapter reports a tests-only accuracy (acceptance + regression renormalized to
100%) and marks the full Whiplash score unavailable.

Input shape:
  {
    "schema_version": 1,
    "instances": [
      {
        "instance_id": "django__django-11099",
        "repo": "django/django",
        "group": "A",                    // A|B|C|D
        "resolved": true,
        "fail_to_pass": {"passed": 2, "total": 2},    // optional
        "pass_to_pass": {"passed": 12, "total": 12},  // optional
        "tokens": {"input": 0, "output": 0, "thinking": 0, "cached": 0, "skill": 0},
        "correction_turns": 0,           // optional, default 0
        "execution_time_ms": 0           // optional, default 0
      }
    ]
  }

Exit 0 = pass, 1 = invalid, 2 = usage error.`;

const GROUPS = ['A', 'B', 'C', 'D'];
const GROUP_LABEL = {
  A: 'casual',
  B: 'blunt',
  C: 'whiplash-commands',
  D: 'whiplash-skills',
};

function isBool(value) {
  return typeof value === 'boolean';
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function ratio(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (!Number.isInteger(obj.passed) || !Number.isInteger(obj.total) || obj.total <= 0) {
    return null;
  }
  if (obj.passed < 0 || obj.passed > obj.total) return null;
  return obj.passed / obj.total;
}

function validateInstance(instance, index) {
  const failures = [];
  if (!instance || typeof instance !== 'object' || Array.isArray(instance)) {
    return [`instances[${index}] must be an object`];
  }
  if (typeof instance.instance_id !== 'string' || !instance.instance_id) {
    failures.push(`instances[${index}]: instance_id is required`);
  }
  if (!GROUPS.includes(instance.group)) {
    failures.push(`instances[${index}]: group must be A, B, C or D`);
  }
  if (!isBool(instance.resolved)) {
    failures.push(`instances[${index}]: resolved must be a boolean`);
  }
  if (instance.fail_to_pass !== undefined && ratio(instance.fail_to_pass) === null) {
    failures.push(`instances[${index}]: fail_to_pass must be {passed, total} with 0 <= passed <= total`);
  }
  if (instance.pass_to_pass !== undefined && ratio(instance.pass_to_pass) === null) {
    failures.push(`instances[${index}]: pass_to_pass must be {passed, total} with 0 <= passed <= total`);
  }
  if (instance.tokens !== undefined) {
    const tokens = instance.tokens;
    if (!tokens || typeof tokens !== 'object') {
      failures.push(`instances[${index}]: tokens must be an object`);
    } else {
      for (const key of ['input', 'output', 'thinking', 'cached', 'skill']) {
        if (tokens[key] !== undefined && (!isFiniteNumber(tokens[key]) || tokens[key] < 0)) {
          failures.push(`instances[${index}]: tokens.${key} must be a non-negative number`);
        }
      }
    }
  }
  if (instance.code_quality !== undefined && (!isFiniteNumber(instance.code_quality) || instance.code_quality < 0 || instance.code_quality > 1)) {
    failures.push(`instances[${index}]: code_quality must be in 0..1`);
  }
  if (instance.scope_adherence !== undefined && (!isFiniteNumber(instance.scope_adherence) || instance.scope_adherence < 0 || instance.scope_adherence > 1)) {
    failures.push(`instances[${index}]: scope_adherence must be in 0..1`);
  }
  return failures;
}

function mean(values) {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round(value, digits) {
  if (value === null || value === undefined) return null;
  const factor = Math.pow(10, digits || 1);
  return Math.round(value * factor) / factor;
}

function adapt(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { pass: false, failures: ['results file must be a JSON object'] };
  }
  if (doc.schema_version !== 1) {
    return { pass: false, failures: ['schema_version must be 1'] };
  }
  if (!Array.isArray(doc.instances) || doc.instances.length === 0) {
    return { pass: false, failures: ['instances must be a non-empty array'] };
  }
  const failures = [];
  doc.instances.forEach((instance, index) => {
    failures.push(...validateInstance(instance, index));
  });
  if (failures.length > 0) return { pass: false, failures };

  const byGroup = {};
  for (const group of GROUPS) byGroup[group] = [];

  let hasQuality = true;
  let hasScope = true;
  let hasTokens = true;

  for (const instance of doc.instances) {
    const f2p = ratio(instance.fail_to_pass);
    const p2p = ratio(instance.pass_to_pass);
    const acceptance = f2p !== null ? f2p === 1 : instance.resolved;
    const regression = p2p !== null ? p2p === 1 : instance.resolved;

    if (instance.code_quality === undefined) hasQuality = false;
    if (instance.scope_adherence === undefined) hasScope = false;
    if (!instance.tokens) hasTokens = false;

    byGroup[instance.group].push({
      task_id: instance.instance_id,
      group: instance.group,
      resolved: instance.resolved,
      acceptance: acceptance,
      regression: regression,
      code_quality: instance.code_quality,
      scope_adherence: instance.scope_adherence,
      tokens:
        instance.tokens !== undefined
          ? {
              input: instance.tokens.input || 0,
              output: instance.tokens.output || 0,
              thinking: instance.tokens.thinking || 0,
              cached: instance.tokens.cached || 0,
              skill: instance.tokens.skill || 0,
            }
          : null,
      correction_turns: instance.correction_turns || 0,
      execution_time_ms: instance.execution_time_ms || 0,
    });
  }

  // SWE-bench native metric: resolution rate per group.
  const swebench = {};
  for (const group of GROUPS) {
    const rows = byGroup[group];
    if (rows.length === 0) {
      swebench[group] = { label: GROUP_LABEL[group], instances: 0, resolved: 0, resolution_rate: null };
      continue;
    }
    const resolved = rows.filter((row) => row.resolved).length;
    swebench[group] = {
      label: GROUP_LABEL[group],
      instances: rows.length,
      resolved,
      resolution_rate: round((resolved / rows.length) * 100),
    };
  }

  // Whiplash weighted accuracy per group. Tests-only accuracy renormalizes
  // acceptance (50%) + regression (20%) over the measured portion (70%) when
  // quality and scope are absent.
  const whiplash = {};
  const fullAccuracy = {};
  const testsOnlyAccuracy = {};

  for (const group of GROUPS) {
    const rows = byGroup[group];
    if (rows.length === 0) {
      whiplash[group] = {
        label: GROUP_LABEL[group],
        instances: 0,
        accuracy_full: null,
        accuracy_tests_only: null,
        tokens_mean: null,
      };
      continue;
    }
    let accuracy = 0;
    let testsOnly = 0;
    let tokensTotal = 0;
    let tokensCount = 0;
    for (const row of rows) {
      const quality = row.code_quality !== undefined ? row.code_quality : 0;
      const scope = row.scope_adherence !== undefined ? row.scope_adherence : 0;
      accuracy +=
        0.5 * (row.acceptance ? 1 : 0) +
        0.2 * (row.regression ? 1 : 0) +
        0.2 * quality +
        0.1 * scope;
      testsOnly +=
        (0.5 / 0.7) * (row.acceptance ? 1 : 0) +
        (0.2 / 0.7) * (row.regression ? 1 : 0);
      if (row.tokens) {
        tokensTotal += row.tokens.input + row.tokens.output + row.tokens.thinking + row.tokens.skill;
        tokensCount += 1;
      }
    }
    fullAccuracy[group] = round((accuracy / rows.length) * 100);
    testsOnlyAccuracy[group] = round((testsOnly / rows.length) * 100);
    whiplash[group] = {
      label: GROUP_LABEL[group],
      instances: rows.length,
      accuracy_full: hasQuality && hasScope ? fullAccuracy[group] : null,
      accuracy_tests_only: testsOnlyAccuracy[group],
      tokens_mean: tokensCount > 0 ? round(tokensTotal / tokensCount) : null,
    };
  }

  // Token savings versus casual, when tokens are present.
  const casualTokens = whiplash.A.tokens_mean;
  for (const group of GROUPS) {
    const row = whiplash[group];
    if (row.tokens_mean !== null && casualTokens !== null && casualTokens > 0) {
      row.token_savings_vs_casual = round(((casualTokens - row.tokens_mean) / casualTokens) * 100);
    } else {
      row.token_savings_vs_casual = null;
    }
  }

  return {
    pass: true,
    failures: [],
    schema_version: 1,
    instances: doc.instances.length,
    notes: [
      'SWE-bench resolution rate = fraction of instances passing all FAIL_TO_PASS and PASS_TO_PASS tests.',
      'Whiplash tests-only accuracy = acceptance + regression renormalized over the measured 70%.',
      hasQuality && hasScope
        ? 'Quality and scope were provided; full weighted accuracy is reported.'
        : 'Quality/scope not provided; full weighted accuracy unavailable, tests-only reported instead.',
      hasTokens
        ? 'Token data present; savings computed with skill and thinking tokens counted.'
        : 'No token data; token savings not computed.',
    ],
    swebench,
    whiplash,
    comparison: {
      resolution_vs_accuracy:
        'Compare swebench[group].resolution_rate against whiplash[group].accuracy_tests_only: both measure test pass, so a gap between them reflects weighting, not quality.',
      what_whiplash_adds:
        'Whiplash adds quality (20%) and scope (10%) to acceptance+regression, plus token efficiency and reliability. SWE-bench tracks only test resolution.',
    },
  };
}

function renderText(result) {
  const lines = [];
  if (!result.pass) {
    lines.push('swebench-adapter: FAILED');
    for (const failure of result.failures) lines.push(`FAIL ${failure}`);
    return lines.join('\n');
  }
  lines.push(`swebench-adapter: OK (${result.instances} instances)`);
  lines.push('');
  lines.push('group                  n     SWE-bench res%  Whiplash tests%  full acc%  tokens    savings');
  for (const group of GROUPS) {
    const s = result.swebench[group];
    const w = result.whiplash[group];
    const fmt = (value) => (value === null || value === undefined ? '-' : String(value));
    lines.push(
      `${String(s.label).padEnd(22)} ${String(s.instances).padEnd(5)} ${fmt(s.resolution_rate).padEnd(16)} ${fmt(w.accuracy_tests_only).padEnd(16)} ${fmt(w.accuracy_full).padEnd(10)} ${fmt(w.tokens_mean).padEnd(9)} ${w.token_savings_vs_casual === null ? '-' : fmt(w.token_savings_vs_casual) + '%'}`
    );
  }
  lines.push('');
  lines.push(`resolution_vs_accuracy: ${result.comparison.resolution_vs_accuracy}`);
  lines.push(`what_whiplash_adds: ${result.comparison.what_whiplash_adds}`);
  lines.push('');
  for (const note of result.notes) lines.push(`note: ${note}`);
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = { help: false, json: false, results: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--results') args.results = argv[++i];
    else throw new Error(`unexpected argument: ${arg}`);
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  if (!args.results) {
    process.stderr.write('--results is required\n');
    return 2;
  }
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(args.results, 'utf8'));
  } catch (error) {
    process.stderr.write(
      `${JSON.stringify({ pass: false, failures: [`malformed results file: ${error.message}`] }, null, 2)}\n`
    );
    return 1;
  }
  const result = adapt(doc);
  if (args.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`${renderText(result)}\n`);
  }
  return result.pass ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { adapt, validateInstance, ratio };
