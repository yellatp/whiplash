'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'hooks', 'user-prompt-submit.cjs');
const { classify } = require(SCRIPT);

test('--help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('classifier passes raw, questions and simple edits', () => {
  assert.equal(classify('//raw rewrite the README').output, null);
  assert.equal(classify('How does checkout work?').output, null);
  assert.equal(classify('rename getUserName in src/user.ts').output, null);
});

test('classifier suggests compile for multi-action and risky prompts', () => {
  assert.equal(classify('add dark mode and fix the sidebar lint errors').kind, 'candidate');
  assert.equal(classify('drop the legacy_orders table').kind, 'candidate');
});

test('CLI prints additionalContext JSON only for candidates', () => {
  const candidate = spawnSync(
    process.execPath,
    [SCRIPT, 'add pagination and update docs/api.md'],
    { encoding: 'utf8' }
  );
  assert.equal(candidate.status, 0);
  const parsed = JSON.parse(candidate.stdout);
  assert.match(parsed.additionalContext, /\/forge-kit:compile-directive/);

  const question = spawnSync(process.execPath, [SCRIPT, 'What is the test command?'], {
    encoding: 'utf8',
  });
  assert.equal(question.status, 0);
  assert.equal(question.stdout, '');
});
