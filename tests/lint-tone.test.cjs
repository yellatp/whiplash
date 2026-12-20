'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'lint-tone.cjs');
const { lintText } = require(SCRIPT);

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
}

test('--help exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('soft fixture fails with hedge violations', () => {
  const result = run([path.join('evals', 'tone', 'soft.md')]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /\[hedge\]/);
});

test('rude fixture fails with insult violations', () => {
  const result = run([path.join('evals', 'tone', 'rude.md')]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /\[insult\]/);
});

test('hard fixture passes', () => {
  const result = run([path.join('evals', 'tone', 'hard.md')]);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /OK /);
});

test('capitalized emphasis is rejected', () => {
  for (const word of ['NEVER', 'ALWAYS', 'CRITICAL', 'IMPORTANT', 'MUST']) {
    const { violations } = lintText(`Do the thing. ${word} skip it.\n`);
    assert.ok(violations.some((item) => item.kind === 'shouting'), word);
  }
});

test('eight must occurrences fail while seven pass', () => {
  const seven = Array.from({ length: 7 }, (_, i) => `Rule ${i + 1} must hold.`).join('\n');
  const eight = `${seven}\nRule 8 must hold.\n`;
  assert.equal(
    lintText(seven).violations.some((item) => item.kind === 'too-many-must'),
    false
  );
  assert.equal(
    lintText(eight).violations.some((item) => item.kind === 'too-many-must'),
    true
  );
});

test('temp markdown file is scanned from a directory argument', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-tone-'));
  try {
    fs.writeFileSync(path.join(dir, 'bad.md'), 'Maybe we should probably do it.\n');
    const result = run([dir]);
    assert.equal(result.status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('process steps must start with a capitalized glossary verb', () => {
  const verbs = new Set(['RUN', 'TRIAGE']);
  assert.equal(
    lintText('## Process\n1. RUN the tests.\n2. TRIAGE the request.\n', verbs).violations.filter((v) => v.kind === 'process-verb').length,
    0
  );
  const bad = lintText('## Process\n1. run the tests.\n2. Do the work.\n', verbs);
  assert.equal(bad.violations.filter((v) => v.kind === 'process-verb').length, 2);
});

test('more than 7 hard rules fails while 7 passes', () => {
  const seven = '## Hard rules\n' + Array.from({ length: 7 }, (_, i) => `- Rule ${i + 1} with reason.`).join('\n');
  const eight = '## Hard rules\n' + Array.from({ length: 8 }, (_, i) => `- Rule ${i + 1} with reason.`).join('\n');
  assert.equal(lintText(seven).violations.some((v) => v.kind === 'too-many-hard-rules'), false);
  assert.equal(lintText(eight).violations.some((v) => v.kind === 'too-many-hard-rules'), true);
});

test('refusal strings must match the documented formats', () => {
  const good = [
    'BLOCKED: MISSING scope_in. Supply scope_in and re-run.',
    'BLOCKED: CONFLICT ui color vs request. Confirm which governs.',
    'BLOCKED: OUT OF SCOPE src/a.ts. Propose a scope amendment or drop the change.',
    'BLOCKED: PENDING SCOPE AMENDMENT am-1. Approve or reject it.',
    'REJECTED: illegal transition compiled -> running.',
  ].join('\n');
  assert.equal(lintText(good).violations.some((v) => v.kind === 'refusal-format'), false);
  const bad = lintText('BLOCKED: something went wrong.\n');
  assert.equal(bad.violations.some((v) => v.kind === 'refusal-format'), true);
});


test('default scan of the repository passes', () => {
  const result = run([]);
  assert.equal(result.status, 0, result.stdout);
});
