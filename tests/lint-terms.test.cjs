'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'lint-terms.cjs');
const BANNED_TERM = ['road', 'map'].join('');

function glossary({ term = 'widget', definedIn = 'README.md', extraTerm = '' } = {}) {
  return `# Glossary

## Terms

| Term | Definition | Defined in |
|---|---|---|
| ${term} | A test term. | ${definedIn} |
${extraTerm}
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

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-terms-'));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  const result = spawnSync(process.execPath, [SCRIPT, '--root', dir], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

test('--help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('repository passes lint-terms', () => {
  const result = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: ROOT });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /lint-terms: OK/);
});

test('banned terms: passing fixture and failing fixture', () => {
  const pass = fixture({
    'GLOSSARY.md': glossary(),
    'README.md': 'The `widget` works.\n',
  });
  assert.equal(pass.status, 0, pass.stdout);
  const fail = fixture({
    'GLOSSARY.md': glossary(),
    'README.md': `The ` + '`widget`' + ` ${BANNED_TERM} promises more.\n`,
  });
  assert.equal(fail.status, 1);
  assert.ok(fail.stdout.includes('banned term "' + BANNED_TERM + '"'));
});

test('backticked tokens: passing fixture and failing fixture', () => {
  const pass = fixture({
    'GLOSSARY.md': glossary(),
    'README.md': 'The `widget` and `RUN` are defined.\n',
  });
  assert.equal(pass.status, 0, pass.stdout);
  const fail = fixture({
    'GLOSSARY.md': glossary(),
    'README.md': 'The `inventedToken` is not defined anywhere.\n',
  });
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /unresolved backticked token `inventedToken`/);
});

test('glossary integrity: passing fixture and failing fixture', () => {
  const pass = fixture({
    'GLOSSARY.md': glossary(),
    'README.md': 'The `widget` works.\n',
  });
  assert.equal(pass.status, 0, pass.stdout);
  const fail = fixture({
    'GLOSSARY.md': glossary({ definedIn: 'missing-file.md' }),
    'README.md': 'The `widget` works.\n',
  });
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /Defined in file missing/);
});

test('glossary term must actually appear in its Defined in file', () => {
  const fail = fixture({
    'GLOSSARY.md': glossary({ term: 'phantom' }),
    'README.md': 'No such word here.\n',
  });
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /does not contain "phantom"/);
});
