'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STUDIO = path.join(ROOT, 'studios', 'flow');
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
  const state = FK.createState(catalog, 'flow');
  return { FK, catalog, state, spec: FK.buildSpec('flow', state, catalog, { now: '2026-12-20T00:00:00.000Z' }) };
}

test('flow catalogs cover blocks and required feature examples', () => {
  const catalog = loadCatalog();
  const blocks = catalog.dimensions.find((dim) => dim.id === 'blocks');
  const features = catalog.dimensions.find((dim) => dim.id === 'features');
  const roles = catalog.dimensions.find((dim) => dim.id === 'roles');
  assert.ok(blocks && features && roles);
  for (const id of ['header', 'nav', 'hero', 'list', 'form', 'table', 'chart', 'card-grid', 'modal', 'empty-state']) {
    assert.ok(blocks.options.some((option) => option.id === id), id);
  }
  for (const id of ['authentication', 'profile', 'search', 'crud', 'file-upload', 'payments', 'notifications', 'settings', 'admin', 'onboarding', 'analytics', 'i18n', 'offline']) {
    assert.ok(features.options.some((option) => option.id === id), id);
  }
  for (const dim of catalog.dimensions) {
    for (const option of dim.options) {
      for (const field of ['id', 'label', 'definition', 'preview', 'tags']) {
        assert.ok(option[field] !== undefined, `${dim.id}/${option.id}: ${field}`);
      }
    }
  }
});

test('flow default export validates and has four views of one state', () => {
  const { FK, catalog, state, spec } = defaultSpec();
  const schema = JSON.parse(fs.readFileSync(path.join(STUDIO, 'schema', 'flow-spec.schema.json'), 'utf8'));
  assert.deepEqual(FK.validateSchema(schema, spec), []);
  assert.equal(spec.studio, 'flow');
  const model = FK.flowModel(state.custom);
  assert.ok(model.nodes.length >= 5);
  assert.ok(model.edges.length >= 4);
  assert.ok(model.nodes.some((node) => node.type === 'start'));
  assert.ok(model.nodes.some((node) => node.type === 'error'));
  assert.ok(model.nodes.some((node) => node.type === 'empty'));
  const matrix = FK.featureScreenMatrix(state.custom.features, state.custom.screens.map((s) => s.id));
  assert.ok(matrix.columns.length >= 5);
  assert.ok(matrix.rows.length >= 3);
  for (const dim of catalog.dimensions) {
    for (const option of dim.options) {
      assert.ok(FK.renderPreview(option.preview, option.label).includes('<'));
    }
  }
});

test('flow fixtures validate and reject as expected', () => {
  const FK = loadFK();
  const schema = JSON.parse(fs.readFileSync(path.join(STUDIO, 'schema', 'flow-spec.schema.json'), 'utf8'));
  const valid = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'flow', 'valid.json'), 'utf8'));
  const invalid = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'flow', 'invalid.json'), 'utf8'));
  assert.deepEqual(FK.validateSchema(schema, valid), []);
  assert.ok(FK.validateSchema(schema, invalid).length > 0);
});

test('built flow studio contains four views, matrix tab, no external requests', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-flow-build-'));
  try {
    const build = spawnSync(process.execPath, [path.join(SCRIPTS, 'build-studio.cjs'), '--studio', 'flow', '--out-dir', out], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stderr);
    const html = fs.readFileSync(path.join(out, 'flow-studio.html'), 'utf8');
    for (const label of ['Flow view', 'Screens', 'Feature map', 'Features x screens', 'Roles', 'Block palette']) {
      assert.ok(html.includes(label), label);
    }
    let stripped = html.replace(/<!--[\s\S]*?-->/g, '').replace(/"\$(?:schema|id)"\s*:\s*"[^"]*"/g, '');
    assert.doesNotMatch(stripped, /https?:\/\//i);
    assert.doesNotMatch(stripped, /<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest/i);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
