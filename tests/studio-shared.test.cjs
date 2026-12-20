'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'build-studio.cjs');

function makeFixtureRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-studio-'));
  fs.cpSync(path.join(ROOT, 'studios', 'shared'), path.join(dir, 'studios', 'shared'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'studios', 'ui', 'catalog'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'studios', 'ui', 'schema'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'studios', 'ui', 'catalog', 'dimensions.json'),
    JSON.stringify({
      dimensions: [
        {
          id: 'artDirection',
          label: 'Art direction',
          default: 'a',
          options: [
            { id: 'a', label: 'Alpha', definition: 'First', preview: { type: 'swatch', color: '#112233' }, tags: ['one'] },
            { id: 'b', label: 'Beta', definition: 'Second', preview: { type: 'swatch', color: '#334455' }, tags: ['two'] },
          ],
        },
      ],
    })
  );
  fs.writeFileSync(
    path.join(dir, 'studios', 'ui', 'schema', 'ui-spec.schema.json'),
    JSON.stringify({ type: 'object', required: ['schema_version'], properties: { schema_version: { const: 1 } } })
  );
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

test('build-studio --help exits 0', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('build is deterministic and --check detects drift', () => {
  const dir = makeFixtureRoot();
  try {
    const out1 = path.join(dir, 'dist1');
    const out2 = path.join(dir, 'dist2');
    const first = run(['--root', dir, '--studio', 'ui', '--out-dir', out1]);
    assert.equal(first.status, 0, first.stderr);
    const second = run(['--root', dir, '--studio', 'ui', '--out-dir', out2]);
    assert.equal(second.status, 0, second.stderr);
    const a = fs.readFileSync(path.join(out1, 'ui-studio.html'));
    const b = fs.readFileSync(path.join(out2, 'ui-studio.html'));
    assert.ok(a.equals(b), 'build output differs between runs');
    const html = a.toString('utf8');
    assert.ok(html.includes('window.FK_STUDIO = "ui"'));
    assert.ok(html.includes('Alpha'));
    assert.ok(!html.includes('__BOOT__'));
    const check = run(['--root', dir, '--studio', 'ui', '--out-dir', out1, '--check']);
    assert.equal(check.status, 0, check.stderr);
    fs.appendFileSync(path.join(out1, 'ui-studio.html'), '\n<!-- drift -->\n');
    const drift = run(['--root', dir, '--studio', 'ui', '--out-dir', out1, '--check']);
    assert.equal(drift.status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('built HTML has no external requests outside schema ids', () => {
  const dir = makeFixtureRoot();
  try {
    const out = path.join(dir, 'dist');
    const result = run(['--root', dir, '--studio', 'ui', '--out-dir', out]);
    assert.equal(result.status, 0, result.stderr);
    let html = fs.readFileSync(path.join(out, 'ui-studio.html'), 'utf8');
    html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/"\$(?:schema|id)"\s*:\s*"[^"]*"/g, '');
    assert.doesNotMatch(html, /https?:\/\//i);
    assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('shared core exposes validate, state, tokens, preview and spec helpers', () => {
  const FK = {};
  const req = (name) => require(path.join(ROOT, 'studios', 'shared', 'core', name));
  for (const name of ['validate.js', 'state.js', 'tokens.js', 'models.js', 'preview.js', 'spec.js']) {
    Object.assign(FK, req(name));
  }
  assert.equal(typeof FK.validateSchema, 'function');
  assert.equal(typeof FK.createState, 'function');
  assert.equal(typeof FK.deriveTokens, 'function');
  assert.equal(typeof FK.renderPreview, 'function');
  assert.equal(typeof FK.buildSpec, 'function');
  assert.ok(FK.contrastRatio('#000000', '#ffffff') > 20);
  const markup = FK.renderPreview({ type: 'swatch', color: '#123456' }, 'Tile');
  assert.ok(markup.includes('<span'));
});
