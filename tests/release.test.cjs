'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

test('all manifests share the package.json version', () => {
  const pkg = readJson('package.json');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(readJson('.claude-plugin/plugin.json').version, pkg.version);
  assert.equal(readJson('.codex-plugin/plugin.json').version, pkg.version);
  const marketplace = readJson('.claude-plugin/marketplace.json');
  for (const plugin of marketplace.plugins) {
    assert.equal(plugin.version, pkg.version);
  }
});

test('CHANGELOG has one Unreleased section and no version headings', () => {
  const text = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const headings = text.split(/\r?\n/).filter((line) => line.startsWith('## '));
  assert.deepEqual(headings, ['## Unreleased']);
  assert.doesNotMatch(text, /version\s+0\.\d/i);
});

test('package.json test script lists every test file', () => {
  const pkg = readJson('package.json');
  const testFiles = fs
    .readdirSync(path.join(ROOT, 'tests'))
    .filter((name) => name.endsWith('.test.cjs'))
    .sort();
  for (const file of testFiles) {
    assert.ok(pkg.scripts.test.includes(`tests/${file}`), file);
  }
});

test('package.json files list covers shipped surfaces', () => {
  const pkg = readJson('package.json');
  for (const entry of [
    'skills',
    'agents',
    'commands',
    'hooks',
    '.claude-plugin',
    '.codex-plugin',
    '.pi',
    'README.md',
    'LICENSE',
    'NOTICE.md',
  ]) {
    assert.ok(pkg.files.includes(entry), entry);
  }
});

test('NOTICE and reference notes list the same reference links', () => {
  const notice = fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
  const notes = fs.readFileSync(path.join(ROOT, 'docs', 'reference-notes.md'), 'utf8');
  const urls = (text) =>
    [...new Set(text.match(/https:\/\/github\.com\/[^\s)]+/g) || [])].sort();
  const noticeUrls = urls(notice).map((url) => url.replace(/\/$/, ''));
  const noteUrls = urls(notes).map((url) => url.replace(/\/$/, ''));
  for (const url of noteUrls) {
    assert.ok(noticeUrls.includes(url), `NOTICE missing ${url}`);
  }
  for (const url of noticeUrls) {
    assert.ok(noteUrls.includes(url), `reference-notes missing ${url}`);
  }
});

test('README does not claim measured eval results', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /SCOPE\.md/);
  // The README reports benchmark results honestly but must not phrase them as
  // measured eval pass/success/improvement percentages.
  assert.doesNotMatch(readme, /\b\d+% (?:pass|success|improvement)/i);
  const guide = fs.readFileSync(path.join(ROOT, 'docs', 'technical-guide.md'), 'utf8');
  assert.match(guide, /not browser-tested/i);
});
