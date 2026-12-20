'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const VERIFY = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'verify.cjs');

function git(cwd, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.email=test@example.com', '-c', 'user.name=Test', ...args],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function makeDirective() {
  return {
    schema_version: 1,
    directive_id: 'reg-1',
    title: 'Fix value',
    project_id: 'p1',
    role: 'builder',
    mode: 'existing',
    complexity: 'standard',
    authority: 'scoped_write',
    raw_intent: 'fix value',
    objective: 'value is 2',
    scope_in: ['src/app.js'],
    scope_out: [],
    actions: ['FIX src/app.js'],
    constraints: [],
    budget: { max_files_changed: 1, max_retries: 1 },
    acceptance: ['value equals 2'],
    acceptance_commands: [],
    assumptions: [],
  };
}

function makeReport(regression) {
  return {
    schema_version: 1,
    directive_id: 'reg-1',
    status: 'done',
    files_modified: ['src/app.js'],
    commands_run: [],
    findings: [],
    outstanding: [],
    regression,
  };
}

function fixture(testSource, baseSource, nextSource) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-regression-'));
  fs.mkdirSync(path.join(dir, '.forge-kit'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(path.join(dir, '.gitignore'), '.forge-kit/\n');
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), baseSource);
  fs.writeFileSync(path.join(dir, 'tests', 'value.test.cjs'), testSource);
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'base']);
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), nextSource);
  return dir;
}

function runVerify(dir, report) {
  fs.writeFileSync(path.join(dir, '.forge-kit', 'directive.json'), JSON.stringify(makeDirective()));
  fs.writeFileSync(path.join(dir, '.forge-kit', 'report.json'), JSON.stringify(report));
  const result = spawnSync(process.execPath, [VERIFY, '--root', dir], { encoding: 'utf8' });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

const TEST = "const assert = require('node:assert');\nconst value = require('../src/app.js');\nassert.strictEqual(value, 2);\n";

test('verify passes when the regression test fails at base_ref and passes now', () => {
  const dir = fixture(TEST, 'module.exports = 1;\n', 'module.exports = 2;\n');
  try {
    const result = runVerify(
      dir,
      makeReport({ test_cmd: 'node tests/value.test.cjs', base_ref: 'HEAD', test_path: 'tests/value.test.cjs' })
    );
    assert.equal(result.status, 0, JSON.stringify(result.json));
    assert.equal(result.json.pass, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('verify detects a test that did not fail before the fix', () => {
  const passingBefore = "const assert = require('node:assert');\nconst value = require('../src/app.js');\nassert.strictEqual(value, 1);\n";
  const dir = fixture(passingBefore, 'module.exports = 1;\n', 'module.exports = 1; // touched\n');
  try {
    const result = runVerify(
      dir,
      makeReport({ test_cmd: 'node tests/value.test.cjs', base_ref: 'HEAD', test_path: 'tests/value.test.cjs' })
    );
    assert.equal(result.status, 1);
    assert.ok(
      result.json.failures.some((item) => item.includes('did not fail before the fix')),
      JSON.stringify(result.json.failures)
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('verify detects a regression test that still fails after the fix', () => {
  const failingAfter = "const assert = require('node:assert');\nconst value = require('../src/app.js');\nassert.strictEqual(value, 3);\n";
  const dir = fixture(failingAfter, 'module.exports = 1;\n', 'module.exports = 2;\n');
  try {
    const result = runVerify(
      dir,
      makeReport({ test_cmd: 'node tests/value.test.cjs', base_ref: 'HEAD', test_path: 'tests/value.test.cjs' })
    );
    assert.equal(result.status, 1);
    assert.ok(
      result.json.failures.some((item) => item.includes('failed after the fix')),
      JSON.stringify(result.json.failures)
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('report schema requires test_cmd and base_ref in regression evidence', () => {
  const dir = fixture(TEST, 'module.exports = 1;\n', 'module.exports = 2;\n');
  try {
    const result = runVerify(dir, makeReport({ test_cmd: 'node tests/value.test.cjs' }));
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('report schema')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bad base_ref fails closed', () => {
  const dir = fixture(TEST, 'module.exports = 1;\n', 'module.exports = 2;\n');
  try {
    const result = runVerify(
      dir,
      makeReport({ test_cmd: 'node tests/value.test.cjs', base_ref: 'no-such-ref', test_path: 'tests/value.test.cjs' })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('base_ref does not resolve')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
