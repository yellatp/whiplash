'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STUDIO = path.join(ROOT, 'studios', 'data');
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
  const state = FK.createState(catalog, 'data');
  return { FK, catalog, state, spec: FK.buildSpec('data', state, catalog, { now: '2026-12-20T00:00:00.000Z' }) };
}

test('data catalog has nine storage choices, field types and ruled recommendations', () => {
  const catalog = loadCatalog();
  const storage = catalog.dimensions.find((dim) => dim.id === 'storage');
  const fieldTypes = catalog.dimensions.find((dim) => dim.id === 'fieldTypes');
  assert.ok(storage && fieldTypes);
  for (const id of ['relational', 'document', 'key-value', 'graph', 'time-series', 'search-index', 'object-storage', 'cache', 'queue']) {
    assert.ok(storage.options.some((option) => option.id === id), id);
  }
  assert.ok(catalog.rules.length >= 3);
  for (const rule of catalog.rules) {
    assert.ok(rule.id && rule.rationale && rule.recommend, rule.id);
    assert.ok(storage.options.some((option) => option.id === rule.recommend), rule.id);
    assert.ok(rule.when && rule.when.kind, rule.id);
  }
  for (const dim of catalog.dimensions) {
    for (const option of dim.options) {
      for (const field of ['id', 'label', 'definition', 'preview', 'tags']) {
        assert.ok(option[field] !== undefined, `${dim.id}/${option.id}: ${field}`);
      }
    }
  }
});

test('default data export validates and recommendation carries rationale and heuristic label', () => {
  const { FK, catalog, spec } = defaultSpec();
  const schema = JSON.parse(fs.readFileSync(path.join(STUDIO, 'schema', 'data-spec.schema.json'), 'utf8'));
  assert.deepEqual(FK.validateSchema(schema, spec), []);
  assert.equal(spec.studio, 'data');
  assert.equal(spec.selections.recommendation.heuristic, true);
  assert.ok(spec.selections.recommendation.rule_id);
  assert.match(spec.selections.recommendation.rationale, /Rule:/);
  const writeOnly = FK.recommendStorage(
    { accessPatterns: [{ name: 'append event', kind: 'write', frequency: 'high' }] },
    catalog
  );
  assert.equal(writeOnly.storage, 'queue');
  assert.equal(writeOnly.rule_id, 'write-high-queue');
  assert.equal(writeOnly.heuristic, true);
  const api = FK.deriveApiSurface(spec.selections);
  assert.equal(api.heuristic, true);
  assert.ok(api.endpoints.length > 0);
  const layout = FK.erLayout(spec.selections.entities);
  assert.equal(layout.length, 2);
  assert.ok(layout[0].x >= 0);
});

test('data fixtures validate and reject as expected', () => {
  const FK = loadFK();
  const schema = JSON.parse(fs.readFileSync(path.join(STUDIO, 'schema', 'data-spec.schema.json'), 'utf8'));
  const valid = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'data', 'valid.json'), 'utf8'));
  const invalid = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'data', 'invalid.json'), 'utf8'));
  assert.deepEqual(FK.validateSchema(schema, valid), []);
  assert.ok(FK.validateSchema(schema, invalid).length > 0);
});

test('built data studio contains seven views and no external requests', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-data-build-'));
  try {
    const build = spawnSync(process.execPath, [path.join(SCRIPTS, 'build-studio.cjs'), '--studio', 'data', '--out-dir', out], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stderr);
    const html = fs.readFileSync(path.join(out, 'data-studio.html'), 'utf8');
    for (const label of ['Storage choice', 'Entities', 'ER diagram', 'Relations', 'Access patterns', 'API surface', 'Non-functional', 'heuristic label']) {
      assert.ok(html.includes(label), label);
    }
    let stripped = html.replace(/<!--[\s\S]*?-->/g, '').replace(/"\$(?:schema|id)"\s*:\s*"[^"]*"/g, '');
    assert.doesNotMatch(stripped, /https?:\/\//i);
    assert.doesNotMatch(stripped, /<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest/i);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
