'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const GATE = path.join(ROOT, 'scripts', 'gate.cjs');
const ADVISE = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'advise.cjs');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'findings.schema.json'), 'utf8'));
const { validateSchema } = require(path.join(ROOT, 'studios', 'shared', 'core', 'validate.js'));
const { validateFindings } = require(GATE);
const VALID = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'audit', 'valid.json'), 'utf8'));
const INVALID = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'audit', 'invalid.json'), 'utf8'));

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [args[0], ...args.slice(1)], { cwd, encoding: 'utf8' });
}

test('audit fixtures match the findings schema', () => {
  assert.deepEqual(validateSchema(SCHEMA, VALID), []);
  assert.deepEqual(validateFindings(VALID, SCHEMA), []);
  assert.ok(validateSchema(SCHEMA, INVALID).length > 0);
  assert.ok(validateFindings(INVALID, SCHEMA).length > 0);
});

test('gate passes valid findings and fails closed on malformed files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-audit-'));
  try {
    const validFile = path.join(dir, 'valid.json');
    fs.writeFileSync(validFile, JSON.stringify(VALID));
    const ok = run([GATE, '--findings', validFile]);
    assert.equal(ok.status, 0, ok.stdout);
    assert.equal(JSON.parse(ok.stdout).pass, true);

    const invalidFile = path.join(dir, 'invalid.json');
    fs.writeFileSync(invalidFile, JSON.stringify(INVALID));
    const bad = run([GATE, '--findings', invalidFile]);
    assert.equal(bad.status, 1);
    assert.equal(JSON.parse(bad.stdout).pass, false);

    const malformedFile = path.join(dir, 'malformed.json');
    fs.writeFileSync(malformedFile, '{not json');
    const malformed = run([GATE, '--findings', malformedFile]);
    assert.equal(malformed.status, 1);
    assert.match(malformed.stdout, /malformed findings file/);

    const help = run([GATE, '--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout.toLowerCase(), /usage/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('gate rejects verified findings without an independent verifier', () => {
  const doc = JSON.parse(JSON.stringify(VALID));
  doc.findings[0].verdict = 'verified';
  assert.ok(validateFindings(doc, SCHEMA).some((item) => item.includes('requires verified_by')));
  doc.findings[0].verified_by = 'agent';
  assert.ok(validateFindings(doc, SCHEMA).some((item) => item.includes('cannot be the agent that found')));
  doc.findings[0].verified_by = 'human';
  assert.deepEqual(validateFindings(doc, SCHEMA), []);
  const dup = JSON.parse(JSON.stringify(VALID));
  dup.findings.push({ ...VALID.findings[0] });
  assert.ok(validateFindings(dup, SCHEMA).some((item) => item.includes('duplicate')));
});

test('gate records a baseline and reports unchanged audited files on the next run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-audit-base-'));
  try {
    fs.mkdirSync(path.join(dir, 'src', 'auth'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'auth', 'session.js'), 'console.log(token);\n');
    fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'export const app = 1;\n');
    const findings = path.join(dir, 'findings.json');
    fs.writeFileSync(findings, JSON.stringify(VALID));
    const baseline = path.join(dir, '.forge-kit', 'audit-baseline.json');
    const first = run([GATE, '--findings', findings, '--root', dir, '--baseline', baseline, '--audited-file', 'src/app.js']);
    assert.equal(first.status, 0, first.stdout);
    const firstJson = JSON.parse(first.stdout);
    assert.deepEqual(firstJson.baseline.skipped_unchanged, []);
    assert.ok(firstJson.baseline.updated.includes('src/auth/session.js'));
    const stored = JSON.parse(fs.readFileSync(baseline, 'utf8'));
    assert.match(stored.files['src/auth/session.js'].sha256, /^[0-9a-f]{64}$/);

    const second = run([GATE, '--findings', findings, '--root', dir, '--baseline', baseline, '--audited-file', 'src/app.js']);
    assert.equal(second.status, 0, second.stdout);
    assert.deepEqual(JSON.parse(second.stdout).baseline.skipped_unchanged, ['src/app.js', 'src/auth/session.js']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('advise prints plan, questions and not measured estimates before an audit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-audit-advise-'));
  try {
    fs.mkdirSync(path.join(dir, '.forge-kit'), { recursive: true });
    const directive = {
      schema_version: 1,
      directive_id: '20261220-audit-security',
      title: 'Audit security',
      project_id: 'p1',
      role: 'investigator',
      mode: 'existing',
      complexity: 'full',
      authority: 'read_only',
      raw_intent: 'audit security',
      objective: 'Security findings are validated.',
      scope_in: ['src/**'],
      scope_out: [],
      actions: ['INSPECT src/app.js', 'REPORT findings'],
      constraints: [],
      budget: { max_files_changed: 0, max_retries: 1 },
      acceptance: ['Findings pass gate.cjs'],
      acceptance_commands: [],
      assumptions: [],
    };
    const file = path.join(dir, '.forge-kit', 'directive.json');
    fs.writeFileSync(file, JSON.stringify(directive));
    const result = run([ADVISE, '--root', dir]);
    assert.equal(result.status, 0, result.stderr);
    const advice = JSON.parse(result.stdout);
    assert.equal(advice.estimate.time, 'not measured');
    assert.equal(advice.estimate.cost, 'not measured');
    assert.equal(advice.starts_nothing, true);
    assert.ok(advice.agent_count >= 2);
    assert.ok(advice.questions.length >= 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
