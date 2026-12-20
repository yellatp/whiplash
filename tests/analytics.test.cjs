'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'validate-analytics-spec.cjs');
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'analytics-spec.schema.json'), 'utf8'));
const { validateSchema } = require(path.join(ROOT, 'studios', 'shared', 'core', 'validate.js'));
const { validateSpec } = require(SCRIPT);

const VALID = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'analytics', 'valid.json'), 'utf8'));
const INVALID = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'analytics', 'invalid.json'), 'utf8'));

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

test('--help exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('valid analytics fixture passes schema and privacy checks', () => {
  assert.deepEqual(validateSchema(SCHEMA, VALID), []);
  assert.deepEqual(validateSpec(VALID, SCHEMA), []);
  const result = run(['--spec', path.join(ROOT, 'evals', 'studio-specs', 'analytics', 'valid.json')]);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(JSON.parse(result.stdout).pass, true);
});

test('invalid analytics fixture fails schema', () => {
  assert.ok(validateSchema(SCHEMA, INVALID).length > 0);
  const result = run(['--spec', path.join(ROOT, 'evals', 'studio-specs', 'analytics', 'invalid.json')]);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).pass, false);
});

test('privacy rules reject PII without consent and unflagged raw identifiers', () => {
  const noConsent = JSON.parse(JSON.stringify(VALID));
  noConsent.selections.events[0].pii = true;
  noConsent.selections.events[0].consent_required = false;
  assert.ok(validateSpec(noConsent, SCHEMA).some((item) => item.includes('consent_required true')));

  const rawId = JSON.parse(JSON.stringify(VALID));
  rawId.selections.events[0].properties.push({ name: 'user_email', type: 'string', pii: false, consent_required: false });
  assert.ok(validateSpec(rawId, SCHEMA).some((item) => item.includes('raw identifier')));
});

test('vendor_neutral must be true and questions must be defined first', () => {
  const bad = JSON.parse(JSON.stringify(VALID));
  bad.vendor_neutral = false;
  bad.selections.questions = [];
  const failures = validateSpec(bad, SCHEMA);
  assert.ok(failures.some((item) => item.includes('vendor_neutral')));
  assert.ok(failures.some((item) => item.includes('questions')));
});

test('missing spec argument exits 2', () => {
  assert.equal(run([]).status, 2);
});
