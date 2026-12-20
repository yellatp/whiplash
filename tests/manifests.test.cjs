'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

test('plugin manifests exist and reference existing skills and commands', () => {
  const claude = readJson('.claude-plugin/plugin.json');
  assert.equal(claude.name, 'forge-kit');
  assert.ok(claude.version);
  assert.equal(claude.skills, './skills');
  assert.ok(fs.existsSync(path.join(ROOT, claude.skills)));

  const marketplace = readJson('.claude-plugin/marketplace.json');
  assert.ok(marketplace.name);
  assert.ok(marketplace.owner);
  assert.ok(Array.isArray(marketplace.plugins) && marketplace.plugins.length > 0);
  assert.equal(marketplace.plugins[0].name, 'forge-kit');

  const codex = readJson('.codex-plugin/plugin.json');
  assert.equal(codex.name, 'forge-kit');
  assert.ok(codex.version);
  assert.ok(fs.existsSync(path.join(ROOT, codex.skills)));

  for (const command of [
    'compile-directive.md',
    'preview-directive.md',
    'show-last-directive.md',
    'setup-project.md',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, 'commands', command)), command);
  }
});

test('Pi adapter uses fields verified in the superpowers package manifest', () => {
  const pkg = readJson('package.json');
  assert.deepEqual(pkg.pi.extensions, ['./.pi/extensions/forge-kit.ts']);
  assert.deepEqual(pkg.pi.skills, ['./skills']);
  assert.ok(pkg.keywords.includes('pi-package'));
  const extension = fs.readFileSync(
    path.join(ROOT, '.pi', 'extensions', 'forge-kit.ts'),
    'utf8'
  );
  assert.match(extension, /import type \{ ExtensionAPI \} from "@earendil-works\/pi-coding-agent"/);
  assert.match(extension, /export default function/);
  assert.match(extension, /pi\.on\("session_start"/);
  assert.match(extension, /pi\.on\("context"/);
  assert.doesNotMatch(extension, /fetch\(|node:https|telemetry|analytics/i);
});

test('user-invoked skills mark disable-model-invocation', () => {
  for (const dir of [
    'compile-directive',
    'preview-directive',
    'show-last-directive',
    'setup-project',
  ]) {
    const text = fs.readFileSync(
      path.join(ROOT, 'skills', dir, 'SKILL.md'),
      'utf8'
    );
    assert.match(text, /^disable-model-invocation: true$/m, dir);
  }
});

test('shipped scripts contain no network or telemetry calls', () => {
  const dirs = [path.join(ROOT, 'skills'), path.join(ROOT, 'hooks')];
  const walk = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  };
  const pattern = /\bfetch\s*\(|require\(['"]node:(?:https?|net|dgram|tls)['"]\)|XMLHttpRequest|sendBeacon|\btelemetry\b|\banalytics\s*\(/i;
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      if (!/\.(?:cjs|js|mjs|ts)$/.test(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      assert.doesNotMatch(text, pattern, file);
    }
  }
});

test('docs required by the layout exist', () => {
  for (const rel of [
    'docs/design.md',
    'docs/reference-notes.md',
    'docs/naming.md',
    'docs/skill-anatomy.md',
    'docs/DELEGATION.md',
    'docs/adapters/claude-code.md',
    'docs/adapters/codex.md',
    'docs/adapters/pi.md',
    'docs/adapters/opencode.md',
    'AGENTS.md',
    'CLAUDE.md',
    'SCOPE.md',
    'GLOSSARY.md',
    'CONTRIBUTING.md',
    'CHANGELOG.md',
    'README.md',
    '.github/workflows/ci.yml',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), rel);
  }
});
