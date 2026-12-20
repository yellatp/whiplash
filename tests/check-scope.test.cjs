'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'check-scope.cjs');
const BANNED_TERM = ['road', 'map'].join('');

function glossary() {
  return `# Glossary

## Terms

| Term | Definition | Defined in |
|---|---|---|
| widget | A test term. | README.md |

## Command verbs

| Verb | Use |
|---|---|
| RUN | Run a command. |

## Banned terms

| Term | Reason |
|---|---|
| ${BANNED_TERM} | The project makes no promises. |
`;
}

function makeFixture(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-scope-'));
  const scope = overrides.scope || `# Scope

## In scope

- **Demo:** \`demo\` and \`scripts/foo.cjs\`. Reason: it is the one job.

## Out of scope

- **Ghost:** refused. Reason: not the one job.

## Changing this file

Propose the change. State the reason. Wait for approval.
`;
  fs.writeFileSync(path.join(dir, 'GLOSSARY.md'), glossary());
  fs.writeFileSync(path.join(dir, 'README.md'), 'The `widget` works.\n');
  fs.writeFileSync(path.join(dir, 'SCOPE.md'), scope);
  if (overrides.brand !== false) {
    fs.writeFileSync(
      path.join(dir, 'brand.json'),
      JSON.stringify({ name: 'forge-kit', specs_dir: '.forge-kit/specs', state_dir: '.forge-kit' })
    );
  }
  fs.mkdirSync(path.join(dir, 'skills', 'demo', 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'demo', 'SKILL.md'), '# demo\n');
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scripts', 'foo.cjs'), "process.exit(0);\n");
  if (overrides.extraSkill) {
    fs.mkdirSync(path.join(dir, 'skills', overrides.extraSkill), { recursive: true });
    fs.writeFileSync(path.join(dir, 'skills', overrides.extraSkill, 'SKILL.md'), '# extra\n');
  }
  if (overrides.lintTerms) {
    fs.copyFileSync(path.join(ROOT, 'scripts', 'lint-terms.cjs'), path.join(dir, 'scripts', 'lint-terms.cjs'));
  }
  const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'SCOPE.md'))).digest('hex');
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'docs', 'scope-log.md'),
    `# Scope log\n\n| Date | Change | Reason | Approved by | scope_sha256 |\n|---|---|---|---|---|\n| 2026-12-20 | test | test | owner | ${overrides.loggedHash || hash} |\n`
  );
  return dir;
}

function runFixture(overrides) {
  const dir = makeFixture(overrides);
  try {
    const result = spawnSync(process.execPath, [SCRIPT, '--root', dir], { encoding: 'utf8' });
    const clean = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'lint-terms.cjs'), '--root', dir], { encoding: 'utf8' });
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('repository passes check-scope', () => {
  const result = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: ROOT });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /check-scope: OK/);
});

test('passing fixture passes check-scope', () => {
  const result = runFixture({ lintTerms: true });
  assert.equal(result.status, 0, result.stdout);
});

test('missing required heading fails', () => {
  const result = runFixture({ scope: '# Scope\n\n## In scope\n\n- **Demo:** `demo`. Reason: x.\n' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /missing heading: Out of scope/);
});

test('bullet without Reason fails', () => {
  const scope = '# Scope\n\n## In scope\n\n- **Demo:** `demo`.\n\n## Out of scope\n\n- **Ghost:** no. Reason: x.\n\n## Changing this file\n\nWait.\n';
  const result = runFixture({ scope });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /bullet missing Reason:/);
});

test('unresolved In scope name fails', () => {
  const scope = '# Scope\n\n## In scope\n\n- **Demo:** `demo` and `ghost-name`. Reason: x.\n\n## Out of scope\n\n- **Ghost:** no. Reason: x.\n\n## Changing this file\n\nWait.\n';
  const result = runFixture({ scope });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /In scope name does not resolve: ghost-name/);
});

test('unnamed skill folder is scope creep', () => {
  const result = runFixture({ extraSkill: 'ghost-skill' });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /scope creep: skills\/ghost-skill is not named in SCOPE\.md In scope/);
});

test('unlogged scope change fails with the required message', () => {
  const result = runFixture({ loggedHash: '0'.repeat(64) });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /BLOCKED: SCOPE\.md changed without a recorded approval\./);
});

test('SCOPE.md failing lint-terms fails check-scope', () => {
  const scope = `# Scope\n\n## In scope\n\n- **Demo:** \`demo\`. Reason: ${BANNED_TERM} said so.\n\n## Out of scope\n\n- **Ghost:** no. Reason: x.\n\n## Changing this file\n\nWait.\n`;
  const result = runFixture({ scope, lintTerms: true });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /SCOPE\.md fails lint-terms\.cjs/);
});
