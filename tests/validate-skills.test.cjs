'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'validate-skills.cjs');

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

function withSkillsCopy(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-validate-'));
  try {
    fs.cpSync(path.join(ROOT, 'skills'), path.join(dir, 'skills'), { recursive: true });
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--help exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('repository passes validation', () => {
  const result = run([]);
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /validate-skills: OK/);
});

test('missing anatomy section fails', () => {
  withSkillsCopy((dir) => {
    const file = path.join(dir, 'skills', 'compile-directive', 'SKILL.md');
    const text = fs.readFileSync(file, 'utf8').replace(/^## Verification[\s\S]*$/m, '');
    fs.writeFileSync(file, text);
    const result = run(['--root', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /missing anatomy section: Verification/);
  });
});

test('line limit over 150 fails', () => {
  withSkillsCopy((dir) => {
    const file = path.join(dir, 'skills', 'preview-directive', 'SKILL.md');
    fs.appendFileSync(file, `\n${'x\n'.repeat(160)}`);
    const result = run(['--root', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /max 150/);
  });
});

test('description without when-not guidance fails', () => {
  withSkillsCopy((dir) => {
    const file = path.join(dir, 'skills', 'show-last-directive', 'SKILL.md');
    const text = fs
      .readFileSync(file, 'utf8')
      .replace(/ Do not use to compile[^.]*\./, '');
    fs.writeFileSync(file, text);
    const result = run(['--root', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /when not to use/);
  });
});

test('broken relative link fails', () => {
  withSkillsCopy((dir) => {
    const file = path.join(dir, 'skills', 'compile-directive', 'SKILL.md');
    fs.appendFileSync(file, '\n[missing](does-not-exist.md)\n');
    const result = run(['--root', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /broken relative link/);
  });
});

test('name not matching folder fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-validate-'));
  try {
    fs.cpSync(
      path.join(ROOT, 'skills', 'compile-directive'),
      path.join(dir, 'skills', 'wrong-name'),
      { recursive: true }
    );
    const result = run(['--root', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /does not match folder/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('shipped file mentioning a reference clone fails', () => {
  withSkillsCopy((dir) => {
    fs.writeFileSync(
      path.join(dir, 'skills', 'compile-directive', 'leak.cjs'),
      "const x = require('../references/cue-skills/index.js');\n"
    );
    const result = run(['--root', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /cue-skills|references\//);
  });
});
