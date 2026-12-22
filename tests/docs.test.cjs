'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('all 15 skills exist and each user-invoked skill has a command wrapper', () => {
  const expected = [
    'compile-directive', 'preview-directive', 'show-last-directive', 'setup-project',
    'choose-skill', 'design-ui-studio', 'design-flow-studio', 'design-data-studio',
    'view-blueprint', 'embed-analytics', 'audit-project', 'plan-tests',
    'write-tests-first', 'diagnose-bug', 'test-in-browser',
  ];
  const dirs = fs
    .readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(dirs, expected.slice().sort());
  for (const name of expected) {
    const text = fs.readFileSync(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8');
    const userInvoked = /^disable-model-invocation:\s*true$/m.test(text);
    const command = path.join(ROOT, 'commands', `${name}.md`);
    if (userInvoked) {
      assert.ok(fs.existsSync(command), `missing command wrapper for ${name}`);
    } else {
      assert.ok(!fs.existsSync(command), `model-invoked skill ${name} should not be a user command`);
    }
  }
});

test('studio specs and audit fixtures have valid and invalid files', () => {
  for (const studio of ['ui', 'flow', 'data', 'analytics']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'evals', 'studio-specs', studio, 'valid.json')), studio);
    assert.ok(fs.existsSync(path.join(ROOT, 'evals', 'studio-specs', studio, 'invalid.json')), studio);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'evals', 'audit', 'valid.json')));
  assert.ok(fs.existsSync(path.join(ROOT, 'evals', 'audit', 'invalid.json')));
});

test('built studios are current and offline', () => {
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts', 'build-studio.cjs'), '--check'],
    { encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const studio of ['ui', 'flow', 'data']) {
    const file = path.join(ROOT, 'studios', 'dist', `${studio}-studio.html`);
    assert.ok(fs.existsSync(file), studio);
    let html = fs.readFileSync(file, 'utf8');
    html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/"\$(?:schema|id)"\s*:\s*"[^"]*"/g, '');
    assert.doesNotMatch(html, /https?:\/\//i, studio);
    assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest/i, studio);
  }
});

test('documentation covers name, scope, vocabulary sources and catalog', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /whiplash/);
  assert.match(readme, /Harsh commands\. Decisive execution\./);
  // The README is a non-technical summary; technical details moved to docs.
  assert.match(readme, /experiment/i);
  assert.match(readme, /docs\/benchmark-results\.md/);
  assert.match(readme, /SCOPE\.md/);
  const guide = fs.readFileSync(path.join(ROOT, 'docs', 'technical-guide.md'), 'utf8');
  assert.match(guide, /not browser-tested/i);
  assert.match(guide, /What the repository ships|Repository layout/);
  const vocab = fs.readFileSync(path.join(ROOT, 'docs', 'design-vocabulary-sources.md'), 'utf8');
  assert.match(vocab, /https:\/\/www\.w3\.org\/TR\/WCAG22\//);
  assert.match(vocab, /https:\/\/tr\.designtokens\.org\/format\//);
  assert.match(vocab, /https:\/\/developer\.mozilla\.org\//);
  const catalog = fs.readFileSync(path.join(ROOT, 'docs', 'skill-catalog.md'), 'utf8');
  for (const repo of ['agent-skills', 'superpowers', 'mattpocock-skills', 'cloudflare-security-audit', 'anthropics-skills', 'cue-skills', 'agents-concerto']) {
    assert.ok(catalog.includes(repo), repo);
  }
  const buildRows = catalog.split(/\r?\n/).filter((line) => /\| Build \|/.test(line));
  assert.ok(buildRows.length === 0, 'no catalog extras are shipped outside SCOPE.md');
  const chooser = fs.readFileSync(path.join(ROOT, 'skills', 'choose-skill', 'SKILL.md'), 'utf8');
  for (const dir of fs.readdirSync(path.join(ROOT, 'skills'))) {
    assert.ok(chooser.includes(dir), `choose-skill missing ${dir}`);
  }
  const scope = fs.readFileSync(path.join(ROOT, 'SCOPE.md'), 'utf8');
  for (const line of scope.split(/\r?\n/).filter((item) => item.startsWith('- '))) {
    assert.match(line, /Reason:/, line);
  }
});

test('NOTICE credits primary vocabulary sources', () => {
  const notice = fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
  for (const phrase of ['WCAG 2.2', 'Design Tokens']) {
    assert.ok(notice.includes(phrase), phrase);
  }
});
