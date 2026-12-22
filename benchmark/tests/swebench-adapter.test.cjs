'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'adapters', 'swebench.cjs');

function writeResults(dir, doc) {
  const file = path.join(dir, 'results.json');
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  return file;
}

function run(file, extra = []) {
  return spawnSync(process.execPath, [SCRIPT, '--results', file, ...extra], {
    encoding: 'utf8',
  });
}

test('swebench-adapter --help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('fails closed on empty instances', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-swe-'));
  const file = writeResults(dir, { schema_version: 1, instances: [] });
  const result = run(file);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /instances must be a non-empty array/);
});

test('maps resolved and test counts to acceptance and regression', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-swe-'));
  const file = writeResults(dir, {
    schema_version: 1,
    instances: [
      {
        instance_id: 'a__a-1',
        group: 'A',
        resolved: false,
        fail_to_pass: { passed: 0, total: 2 },
        pass_to_pass: { passed: 12, total: 12 },
      },
      {
        instance_id: 'a__a-1',
        group: 'C',
        resolved: true,
        fail_to_pass: { passed: 2, total: 2 },
        pass_to_pass: { passed: 12, total: 12 },
      },
    ],
  });
  const result = run(file, ['--json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);

  // SWE-bench resolution rate: A resolved 0/1, C resolved 1/1.
  assert.equal(report.swebench.A.resolution_rate, 0);
  assert.equal(report.swebench.C.resolution_rate, 100);

  // Tests-only accuracy: A has acceptance 0, regression 1 -> 0.2/0.7 = 28.6.
  assert.equal(report.whiplash.A.accuracy_tests_only, 28.6);
  // C has acceptance 1, regression 1 -> 100.
  assert.equal(report.whiplash.C.accuracy_tests_only, 100);

  // No quality/scope -> full accuracy unavailable.
  assert.equal(report.whiplash.C.accuracy_full, null);
});

test('collapses to resolved flag when test counts are absent', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-swe-'));
  const file = writeResults(dir, {
    schema_version: 1,
    instances: [
      { instance_id: 'b__b-1', group: 'B', resolved: true },
      { instance_id: 'b__b-2', group: 'B', resolved: false },
    ],
  });
  const result = run(file, ['--json']);
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.swebench.B.resolution_rate, 50);
  // Both instances collapse: resolved true -> 100, resolved false -> 0.
  assert.equal(report.whiplash.B.accuracy_tests_only, 50);
});

test('computes full accuracy and token savings when quality, scope and tokens present', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-swe-'));
  const file = writeResults(dir, {
    schema_version: 1,
    instances: [
      {
        instance_id: 'c__c-1',
        group: 'A',
        resolved: true,
        fail_to_pass: { passed: 2, total: 2 },
        pass_to_pass: { passed: 12, total: 12 },
        code_quality: 0.8,
        scope_adherence: 0.9,
        tokens: { input: 1000, output: 11000, thinking: 0, cached: 0, skill: 0 },
      },
      {
        instance_id: 'c__c-1',
        group: 'D',
        resolved: true,
        fail_to_pass: { passed: 2, total: 2 },
        pass_to_pass: { passed: 12, total: 12 },
        code_quality: 0.9,
        scope_adherence: 1.0,
        tokens: { input: 700, output: 4000, thinking: 0, cached: 0, skill: 1000 },
      },
    ],
  });
  const result = run(file, ['--json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);

  assert.equal(report.whiplash.A.accuracy_full, 95);
  assert.equal(report.whiplash.A.tokens_mean, 12000);
  assert.equal(report.whiplash.D.tokens_mean, 5700);
  // (12000 - 5700) / 12000 = 52.5; skill tokens counted.
  assert.equal(report.whiplash.D.token_savings_vs_casual, 52.5);
});

test('rejects malformed fail_to_pass counts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-swe-'));
  const file = writeResults(dir, {
    schema_version: 1,
    instances: [
      {
        instance_id: 'd__d-1',
        group: 'A',
        resolved: true,
        fail_to_pass: { passed: 3, total: 2 },
      },
    ],
  });
  const result = run(file);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /fail_to_pass/);
});
