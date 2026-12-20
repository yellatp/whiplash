'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'bump-version.cjs');
const { bumpVersion } = require(SCRIPT);

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

function withFixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-bump-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'fixture', version: '0.1.0' }, null, 2)
    );
    fs.mkdirSync(path.join(dir, '.claude-plugin'));
    fs.writeFileSync(
      path.join(dir, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name: 'fixture', version: '0.1.0' }, null, 2)
    );
    fs.writeFileSync(
      path.join(dir, '.claude-plugin', 'marketplace.json'),
      JSON.stringify(
        { name: 'fixture', plugins: [{ name: 'fixture', version: '0.1.0' }] },
        null,
        2
      )
    );
    fs.mkdirSync(path.join(dir, '.codex-plugin'));
    fs.writeFileSync(
      path.join(dir, '.codex-plugin', 'plugin.json'),
      JSON.stringify({ name: 'fixture', version: '0.1.0' }, null, 2)
    );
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

test('bumpVersion handles patch, minor, major and explicit versions', () => {
  assert.equal(bumpVersion('0.1.0', 'patch'), '0.1.1');
  assert.equal(bumpVersion('0.1.0', 'minor'), '0.2.0');
  assert.equal(bumpVersion('0.1.0', 'major'), '1.0.0');
  assert.equal(bumpVersion('0.1.0', '2.5.1'), '2.5.1');
  assert.throws(() => bumpVersion('0.1.0', 'huge'));
});

test('patch updates package and all manifests', () => {
  withFixture((dir) => {
    const result = run(['--root', dir, 'patch']);
    assert.equal(result.status, 0, result.stderr);
    const summary = JSON.parse(result.stdout);
    assert.equal(summary.from, '0.1.0');
    assert.equal(summary.to, '0.1.1');
    assert.equal(summary.files.length, 4);
    for (const rel of [
      'package.json',
      '.claude-plugin/plugin.json',
      '.codex-plugin/plugin.json',
    ]) {
      const data = JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));
      assert.equal(data.version, '0.1.1', rel);
    }
    const market = JSON.parse(
      fs.readFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), 'utf8')
    );
    assert.equal(market.plugins[0].version, '0.1.1');
  });
});

test('explicit version and dry-run behave', () => {
  withFixture((dir) => {
    const dry = run(['--root', dir, '--dry-run', '9.9.9']);
    assert.equal(dry.status, 0, dry.stderr);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '0.1.0');
    const real = run(['--root', dir, '3.2.1']);
    assert.equal(real.status, 0, real.stderr);
    const updated = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.equal(updated.version, '3.2.1');
  });
});

test('invalid spec and missing package fail', () => {
  withFixture((dir) => {
    const bad = run(['--root', dir, 'nonsense-version']);
    assert.notEqual(bad.status, 0);
  });
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-bump-empty-'));
  try {
    const missing = run(['--root', empty]);
    assert.notEqual(missing.status, 0);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});
