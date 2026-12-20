'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STUDIO = path.join(ROOT, 'studios', 'ui');
const SCRIPTS = path.join(ROOT, 'scripts');

function loadFK() {
  const FK = {};
  const base = path.join(ROOT, 'studios', 'shared', 'core');
  for (const name of ['validate.js', 'state.js', 'tokens.js', 'models.js', 'preview.js', 'spec.js']) {
    Object.assign(FK, require(path.join(base, name)));
  }
  return FK;
}

function loadCatalog() {
  const { mergeCatalog } = require(path.join(SCRIPTS, 'build-studio.cjs'));
  return mergeCatalog(path.join(STUDIO, 'catalog'));
}

function defaultSpec() {
  const FK = loadFK();
  const catalog = loadCatalog();
  const state = FK.createState(catalog, 'ui');
  return { FK, catalog, spec: FK.buildSpec('ui', state, catalog, { now: '2026-12-20T00:00:00.000Z' }) };
}

test('UI catalog covers all twelve dimensions and required vocabulary', () => {
  const catalog = loadCatalog();
  const ids = catalog.dimensions.filter((dim) => !dim.kind || dim.kind === 'selection').map((dim) => dim.id);
  assert.deepEqual(
    [...ids].sort(),
    [
      'artDirection', 'borders', 'color', 'components', 'composition', 'elevation',
      'iconography', 'layoutSystem', 'layoutType', 'motion', 'texture', 'typography',
    ]
  );
  const text = JSON.stringify(catalog).toLowerCase();
  for (const term of [
    'minimalist', 'editorial', 'brutalist', 'playful', 'corporate', 'retro', 'organic', 'high-tech', 'luxury',
    'single column', 'sidebar plus content', 'dashboard grid', 'split screen', 'bento', 'magazine', 'centered card', 'kanban', 'masonry', 'holy grail',
    'flex', 'grid', '4pt', '8pt', 'breakpoint', 'container', 'density',
    'whitespace', 'hierarchy', 'alignment', 'rhythm', 'symmetry', 'asymmetry', 'focal',
    'monochrome', 'analogous', 'complementary', 'triadic', 'primary', 'surface', 'text', 'success', 'warning', 'danger', 'light', 'dark', 'both', 'aa', 'aaa',
    'humanist', 'geometric', 'grotesque', 'transitional serif', 'slab', 'mono', 'ratio', 'weights', 'line height', 'letter spacing', 'pairing',
    'radius', 'border', 'outline', 'hairline', 'heavy',
    'flat', 'soft shadow', 'hard shadow', 'glass', 'tonal',
    'noise', 'film grain', 'paper', 'halftone', 'intensity',
    'outline', 'filled', 'duotone', 'photo', 'illustration', 'abstract',
    'easing', 'duration',
    'button', 'input', 'card', 'nav',
  ]) {
    assert.ok(text.includes(term), `UI catalog missing vocabulary: ${term}`);
  }
  for (const dim of catalog.dimensions) {
    assert.ok(dim.options.length >= 3, dim.id);
    for (const option of dim.options) {
      for (const field of ['id', 'label', 'definition', 'preview', 'tags']) {
        assert.ok(option[field] !== undefined, `${dim.id}/${option.id}: ${field}`);
      }
    }
  }
});

test('every UI catalog option preview renders', () => {
  const FK = loadFK();
  const catalog = loadCatalog();
  for (const dim of catalog.dimensions) {
    for (const option of dim.options) {
      const markup = FK.renderPreview(option.preview, option.label);
      assert.ok(typeof markup === 'string' && markup.includes('<'), `${dim.id}/${option.id}`);
    }
  }
});

test('default UI export validates against the schema', () => {
  const { FK, spec } = defaultSpec();
  const schema = JSON.parse(fs.readFileSync(path.join(STUDIO, 'schema', 'ui-spec.schema.json'), 'utf8'));
  assert.deepEqual(FK.validateSchema(schema, spec), []);
  assert.equal(spec.schema_version, 1);
  assert.equal(spec.studio, 'ui');
  assert.ok(spec.tokens.color.primary);
  assert.ok(spec.tokens.contrast.textOnSurface > 4.5);
});

test('UI valid and invalid fixtures match the schema', () => {
  const FK = loadFK();
  const schema = JSON.parse(fs.readFileSync(path.join(STUDIO, 'schema', 'ui-spec.schema.json'), 'utf8'));
  const valid = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'ui', 'valid.json'), 'utf8')
  );
  const invalid = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'ui', 'invalid.json'), 'utf8')
  );
  assert.deepEqual(FK.validateSchema(schema, valid), []);
  assert.ok(FK.validateSchema(schema, invalid).length > 0);
});

test('UI studio builds deterministically and has no external requests', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-ui-build-'));
  try {
    const first = spawnSync(process.execPath, [path.join(SCRIPTS, 'build-studio.cjs'), '--studio', 'ui', '--out-dir', out], { encoding: 'utf8' });
    assert.equal(first.status, 0, first.stderr);
    const file = path.join(out, 'ui-studio.html');
    const once = fs.readFileSync(file, 'utf8');
    const second = spawnSync(process.execPath, [path.join(SCRIPTS, 'build-studio.cjs'), '--studio', 'ui', '--out-dir', out], { encoding: 'utf8' });
    assert.equal(second.status, 0, second.stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), once);
    assert.match(once, /UI design studio/);
    assert.match(once, /vocab-panel/);
    assert.match(once, /Compare directions|compare/);
    let stripped = once.replace(/<!--[\s\S]*?-->/g, '').replace(/"\$(?:schema|id)"\s*:\s*"[^"]*"/g, '');
    assert.doesNotMatch(stripped, /https?:\/\//i);
    assert.doesNotMatch(stripped, /<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest/i);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('check-tokens passes matching CSS and fails a mismatch', () => {
  const { FK, spec } = defaultSpec();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-tokens-'));
  try {
    const specFile = path.join(dir, 'ui-spec.json');
    const cssFile = path.join(dir, 'tokens.css');
    fs.writeFileSync(specFile, JSON.stringify(spec));
    fs.writeFileSync(cssFile, FK.toCssVariables(spec.tokens));
    const ok = spawnSync(process.execPath, [path.join(SCRIPTS, 'check-tokens.cjs'), '--spec', specFile, '--css', cssFile], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout);
    assert.equal(JSON.parse(ok.stdout).pass, true);
    fs.writeFileSync(cssFile, FK.toCssVariables(spec.tokens).replace(/--color-primary: #[0-9a-f]+;/, '--color-primary: #ff0000;'));
    const bad = spawnSync(process.execPath, [path.join(SCRIPTS, 'check-tokens.cjs'), '--spec', specFile, '--css', cssFile], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.equal(JSON.parse(bad.stdout).pass, false);
    const help = spawnSync(process.execPath, [path.join(SCRIPTS, 'check-tokens.cjs'), '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
