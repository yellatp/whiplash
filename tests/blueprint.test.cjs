'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS = path.join(ROOT, 'scripts');
const { readSpecs, checkGaps } = require(path.join(SCRIPTS, 'check-blueprint.cjs'));

function baseSpecs() {
  return {
    'ui-spec.json': JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'studio-specs', 'ui', 'valid.json'), 'utf8')),
    'flow-spec.json': {
      schema_version: 1,
      studio: 'flow',
      created_at: '2026-12-20T00:00:00Z',
      selections: {
        screens: [
          { id: 'home', name: 'Home', type: 'start', blocks: ['header', 'list'] },
          { id: 'orders', name: 'Orders', type: 'screen', blocks: ['header', 'table'] },
          { id: 'error', name: 'Error', type: 'error', blocks: ['header', 'empty-state'] },
          { id: 'empty', name: 'Empty', type: 'empty', blocks: ['header', 'empty-state'] },
        ],
        transitions: [
          { from: 'home', to: 'orders', trigger: 'open orders', condition: '' },
          { from: 'orders', to: 'empty', trigger: 'no rows', condition: '' },
          { from: 'orders', to: 'error', trigger: 'request fails', condition: '' },
          { from: 'error', to: 'home', trigger: 'retry', condition: '' },
          { from: 'empty', to: 'orders', trigger: 'refresh', condition: '' },
        ],
        features: [
          { id: 'orders', label: 'Orders', priority: 'must', phase: '1', screens: ['home', 'orders'] },
        ],
        roles: [{ id: 'member', name: 'Member', reach: ['home', 'orders'] }],
      },
    },
    'data-spec.json': {
      schema_version: 1,
      studio: 'data',
      created_at: '2026-12-20T00:00:00Z',
      selections: {
        storage: 'relational',
        entities: [
          { id: 'order', name: 'Order', fields: [{ name: 'id', type: 'uuid', required: true, unique: true, pii: false }] },
        ],
        relations: [],
        accessPatterns: [{ name: 'list orders', kind: 'read', frequency: 'high' }],
        apiStyle: 'REST',
        nonFunctional: {},
      },
    },
    'analytics-spec.json': {
      schema_version: 1,
      studio: 'analytics',
      created_at: '2026-12-20T00:00:00Z',
      selections: {
        questions: [{ id: 'q1', question: 'How many orders are created?' }],
        events: [
          {
            id: 'order_created',
            name: 'Order created',
            description: 'Fires after an order is stored.',
            trigger_screen: 'orders',
            entity: 'order',
            properties: [{ name: 'order_id', type: 'string', pii: false, consent_required: false }],
            pii: false,
            consent_required: false,
          },
        ],
        dashboards: [{ id: 'orders-kpi', metric: 'orders created', chart_type: 'kpi', placement: 'top', refresh: 'hourly' }],
        placement: 'dedicated-page',
      },
    },
  };
}

function evaluate(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-blueprint-'));
  try {
    for (const [name, data] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), JSON.stringify(data, null, 2));
    }
    const { specs, gaps: loadGaps } = readSpecs(dir);
    return { dir, specs, gaps: [...loadGaps, ...checkGaps(specs)] };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function expectRule(rule, mutateFail, mutatePass) {
  const passFiles = baseSpecs();
  if (mutatePass) mutatePass(passFiles);
  const passResult = evaluate(passFiles);
  assert.deepEqual(passResult.gaps, [], `pass fixture gaps: ${JSON.stringify(passResult.gaps)}`);
  const failFiles = baseSpecs();
  mutateFail(failFiles);
  const failResult = evaluate(failFiles);
  assert.ok(
    failResult.gaps.some((gap) => gap.rule === rule),
    `expected rule ${rule}; got ${JSON.stringify(failResult.gaps)}`
  );
}

test('--help exits 0 for blueprint scripts', () => {
  for (const name of ['check-blueprint.cjs', 'build-blueprint.cjs']) {
    const result = spawnSync(process.execPath, [path.join(SCRIPTS, name), '--help'], { encoding: 'utf8' });
    assert.equal(result.status, 0, name);
    assert.match(result.stdout.toLowerCase(), /usage/);
  }
});

test('base blueprint fixture has no gaps', () => {
  const files = baseSpecs();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-blueprint-base-'));
  try {
    for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
    const { specs, gaps: loadGaps } = readSpecs(dir);
    assert.deepEqual([...loadGaps, ...checkGaps(specs)], []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('gap rule: screen feature needs an entity', () => {
  expectRule(
    'feature-needs-entity',
    (files) => {
      files['flow-spec.json'].selections.features.push({ id: 'payments', label: 'Payments', priority: 'must', phase: '2', screens: ['orders'] });
    },
    (files) => {
      files['flow-spec.json'].selections.features.push({ id: 'payments', label: 'Payments', priority: 'must', phase: '2', screens: ['orders'] });
      files['data-spec.json'].selections.entities.push({ id: 'payment', name: 'Payment', fields: [{ name: 'id', type: 'uuid', required: true, unique: true, pii: false }] });
    }
  );
});

test('gap rule: entity unused by any screen', () => {
  expectRule('entity-unused-by-screen', (files) => {
    files['data-spec.json'].selections.entities.push({ id: 'audit_log', name: 'Audit log', fields: [{ name: 'id', type: 'uuid', required: true, unique: true, pii: false }] });
  });
});

test('gap rule: dead-end screen with no exit', () => {
  expectRule('screen-no-exit', (files) => {
    files['flow-spec.json'].selections.screens.push({ id: 'orphan', name: 'Orphan', type: 'screen', blocks: ['header'] });
  });
});

test('gap rule: flow without error or empty state', () => {
  expectRule('flow-missing-error-empty', (files) => {
    const flow = files['flow-spec.json'].selections;
    flow.screens = flow.screens.filter((screen) => !['error', 'empty'].includes(screen.type));
    flow.transitions = [
      { from: 'home', to: 'orders', trigger: 'open', condition: '' },
      { from: 'orders', to: 'home', trigger: 'back', condition: '' },
    ];
  });
});

test('gap rule: analytics event references unknown screen', () => {
  expectRule('analytics-unknown-screen', (files) => {
    files['analytics-spec.json'].selections.events[0].trigger_screen = 'ghost';
  });
});

test('gap rule: analytics event references unknown entity', () => {
  expectRule('analytics-unknown-entity', (files) => {
    files['analytics-spec.json'].selections.events[0].entity = 'ghost';
  });
});

test('gap rule: unsupported schema version', () => {
  expectRule('unsupported-schema-version', (files) => {
    files['data-spec.json'].schema_version = 2;
  });
});

test('check-blueprint writes blueprint-gaps.json and build-blueprint writes offline HTML', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-blueprint-cli-'));
  try {
    const specsDir = path.join(dir, 'specs');
    fs.mkdirSync(specsDir);
    const files = baseSpecs();
    files['flow-spec.json'].selections.screens.push({ id: 'orphan', name: 'Orphan', type: 'screen', blocks: ['header'] });
    for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(specsDir, name), JSON.stringify(data));
    const out = path.join(dir, 'blueprint-gaps.json');
    const check = spawnSync(process.execPath, [path.join(SCRIPTS, 'check-blueprint.cjs'), '--specs', specsDir, '--out', out], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(report.schema_version, 1);
    assert.ok(report.gaps.some((gap) => gap.rule === 'screen-no-exit' && gap.subject === 'orphan'));
    assert.deepEqual(report.present.sort(), ['analytics', 'data', 'flow', 'ui']);
    const failOnGaps = spawnSync(process.execPath, [path.join(SCRIPTS, 'check-blueprint.cjs'), '--specs', specsDir, '--out', out, '--fail-on-gaps'], { encoding: 'utf8' });
    assert.equal(failOnGaps.status, 1);

    const htmlOut = path.join(dir, 'blueprint.html');
    const build1 = spawnSync(process.execPath, [path.join(SCRIPTS, 'build-blueprint.cjs'), '--specs', specsDir, '--out', htmlOut], { encoding: 'utf8' });
    assert.equal(build1.status, 0, build1.stderr);
    const html = fs.readFileSync(htmlOut, 'utf8');
    const build2 = spawnSync(process.execPath, [path.join(SCRIPTS, 'build-blueprint.cjs'), '--specs', specsDir, '--out', htmlOut], { encoding: 'utf8' });
    assert.equal(build2.status, 0, build2.stderr);
    assert.equal(fs.readFileSync(htmlOut, 'utf8'), html);
    for (const header of ['UI', 'FLOW', 'DATA', 'ANALYTICS', 'TESTS']) {
      assert.ok(html.includes(`<th>${header}</th>`), header);
    }
    assert.ok(html.includes('screen-no-exit'));
    assert.doesNotMatch(html, /https?:\/\//i);
    assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
