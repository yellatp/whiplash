'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'grade-benchmark.cjs');

function makeRun(group, overrides) {
  return Object.assign(
    {
      task_id: 'v2-01',
      group,
      skills: false,
      trial: 1,
      tokens: { input: 1000, cached: 200, output: 11000, reasoning: 0, local: 100, token_measured: true },
      acceptance_passed: true,
      regression_passed: true,
      first_try_passed: true,
      code_quality: 0.8,
      scope_adherence: 0.9,
      correction_turns: 1,
      execution_time_ms: 500000,
      out_of_scope_files: 0,
    },
    overrides
  );
}

function writeResults(dir, doc) {
  const file = path.join(dir, 'results.json');
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  return file;
}

function run(file, extra = []) {
  return spawnSync(process.execPath, [SCRIPT, '--results', file, ...extra], { encoding: 'utf8' });
}

test('grade-benchmark --help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('fails closed on empty runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-bench-'));
  const file = writeResults(dir, { schema_version: 2, runs: [] });
  const result = run(file);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /runs must be a non-empty array/);
});

test('fails closed on malformed run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-bench-'));
  const file = writeResults(dir, { schema_version: 2, runs: [makeRun('A', { group: 'Z' })] });
  const result = run(file);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /group must be A, B or C/);
});

test('billed tokens exclude reasoning (no double count)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-bench-'));
  const file = writeResults(dir, {
    schema_version: 2,
    model: 'test',
    runs: [
      makeRun('A', { tokens: { input: 1000, cached: 0, output: 11000, reasoning: 5000, local: 0, token_measured: true } }),
      makeRun('B', { tokens: { input: 700, cached: 0, output: 4000, reasoning: 2000, local: 500, token_measured: true } }),
    ],
  });
  const result = run(file, ['--json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  // billed = input + output only; reasoning is a subset of output, NOT added.
  assert.equal(report.groups.A.billed_tokens_mean, 12000);
  assert.equal(report.groups.B.billed_tokens_mean, 4700);
  // savings = (12000 - 4700) / 12000
  assert.equal(report.groups.B.token_savings_vs_raw, 60.8);
});

test('reports raw metrics and never fabricates cost/composite when unmeasured', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-bench-'));
  const file = writeResults(dir, {
    schema_version: 2,
    runs: [
      makeRun('A', { tokens: { input: 0, cached: 0, output: 0, reasoning: 0, local: 0, token_measured: false } }),
      makeRun('C', { tokens: { input: 0, cached: 0, output: 0, reasoning: 0, local: 0, token_measured: false } }),
    ],
  });
  const result = run(file, ['--json']);
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.groups.B.runs, 0);
  assert.equal(report.groups.A.accuracy_mean, 95); // raw accuracy still reported
  assert.equal(report.groups.A.billed_tokens_mean, null);
  assert.equal(report.groups.A.composite, null);
  assert.equal(report.groups.C.cost_mean, null);
});

test('separates first-try pass from final pass', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-bench-'));
  const file = writeResults(dir, {
    schema_version: 2,
    runs: [
      makeRun('A', { first_try_passed: false, correction_turns: 2, acceptance_passed: true }),
    ],
  });
  const result = run(file, ['--json']);
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.groups.A.first_try_pass_rate, 0);
  assert.equal(report.groups.A.final_pass_rate, 100);
  assert.equal(report.groups.A.correction_turns_mean, 2);
});
