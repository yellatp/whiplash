'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS = path.join(ROOT, 'skills', 'compile-directive', 'scripts');
const GATHER = path.join(SCRIPTS, 'gather-context.cjs');
const LINT = path.join(SCRIPTS, 'lint-directive.cjs');

function directiveV(version) {
  const base = {
    directive_id: '20261220-spec-check',
    title: 'Check spec refs',
    project_id: 'p1',
    role: 'builder',
    mode: 'existing',
    complexity: 'standard',
    authority: 'scoped_write',
    raw_intent: 'do the work',
    objective: 'Work is done.',
    scope_in: [],
    scope_out: [],
    actions: ['REPORT findings'],
    constraints: [],
    budget: { max_files_changed: 1, max_retries: 1 },
    acceptance: ['Report is present'],
    acceptance_commands: [],
    assumptions: [],
  };
  base.schema_version = version;
  const ordered = { schema_version: version };
  for (const [key, value] of Object.entries(base)) if (key !== 'schema_version') ordered[key] = value;
  return ordered;
}

test('gather-context adds validated specs with path, schema_version, sha256 and summary', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-specs-'));
  try {
    fs.mkdirSync(path.join(dir, '.forge-kit', 'specs'), { recursive: true });
    fs.copyFileSync(
      path.join(ROOT, 'evals', 'studio-specs', 'ui', 'valid.json'),
      path.join(dir, '.forge-kit', 'specs', 'ui-spec.json')
    );
    fs.copyFileSync(
      path.join(ROOT, 'evals', 'studio-specs', 'flow', 'valid.json'),
      path.join(dir, '.forge-kit', 'specs', 'flow-spec.json')
    );
    fs.copyFileSync(
      path.join(ROOT, 'evals', 'studio-specs', 'data', 'invalid.json'),
      path.join(dir, '.forge-kit', 'specs', 'data-spec.json')
    );
    const result = spawnSync(process.execPath, [GATHER, 'check specs'], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const ctx = JSON.parse(result.stdout);
    assert.equal(ctx.specs.ui.path, '.forge-kit/specs/ui-spec.json');
    assert.equal(ctx.specs.ui.schema_version, 1);
    assert.match(ctx.specs.ui.sha256, /^[0-9a-f]{64}$/);
    assert.equal(ctx.specs.ui.valid, true);
    assert.match(ctx.specs.ui.summary, /UI spec/);
    assert.equal(ctx.specs.flow.valid, true);
    assert.match(ctx.specs.flow.summary, /Flow spec/);
    assert.equal(ctx.specs.data.valid, false);
    assert.ok(ctx.specs.data.errors.length > 0);
    assert.equal(ctx.specs.analytics, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('lint-directive resolves SPEC_REFS pointers and rejects broken pointers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-spec-lint-'));
  try {
    fs.mkdirSync(path.join(dir, '.forge-kit', 'specs'), { recursive: true });
    fs.copyFileSync(
      path.join(ROOT, 'evals', 'studio-specs', 'ui', 'valid.json'),
      path.join(dir, '.forge-kit', 'specs', 'ui-spec.json')
    );
    const context = {
      project_id: 'p1',
      root: dir,
      specs: { ui: { path: '.forge-kit/specs/ui-spec.json', schema_version: 1 }, flow: null, data: null, analytics: null },
    };
    const contextFile = path.join(dir, '.forge-kit', 'context.json');
    fs.writeFileSync(contextFile, JSON.stringify(context));
    const run = (directive) => {
      const file = path.join(dir, '.forge-kit', 'directive.json');
      fs.writeFileSync(file, JSON.stringify(directive));
      const result = spawnSync(process.execPath, [LINT, '--directive', file, '--context', contextFile, '--raw', 'do the work'], { encoding: 'utf8' });
      return { status: result.status, json: JSON.parse(result.stdout) };
    };
    const good = directiveV(2);
    good.spec_refs = ['ui-spec#/tokens/color/primary', 'ui-spec.json#/selections/color'];
    const ok = run(good);
    assert.equal(ok.status, 0, JSON.stringify(ok.json));
    const bad = directiveV(2);
    bad.spec_refs = ['ui-spec#/tokens/color/does-not-exist'];
    const fail = run(bad);
    assert.equal(fail.status, 1);
    assert.ok(fail.json.failures.some((item) => item.includes('SPEC_REFS pointer does not resolve')));
    const missingSpec = directiveV(2);
    missingSpec.spec_refs = ['flow-spec#/selections/screens'];
    const fail2 = run(missingSpec);
    assert.equal(fail2.status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('spec values count as a grounding source for paths', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-spec-ground-'));
  try {
    fs.mkdirSync(path.join(dir, '.forge-kit', 'specs'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.forge-kit', 'specs', 'ui-spec.json'),
      JSON.stringify({ schema_version: 1, studio: 'ui', created_at: 'x', selections: {}, tokens: { file: 'src/from-spec.ts' } })
    );
    const context = {
      project_id: 'p1',
      root: dir,
      specs: { ui: { path: '.forge-kit/specs/ui-spec.json', schema_version: 1 }, flow: null, data: null, analytics: null },
    };
    const contextFile = path.join(dir, '.forge-kit', 'context.json');
    fs.writeFileSync(contextFile, JSON.stringify(context));
    const directive = directiveV(2);
    directive.scope_in = ['src/from-spec.ts'];
    directive.actions = ['INSPECT src/from-spec.ts'];
    directive.spec_refs = ['ui-spec#/tokens/file'];
    const file = path.join(dir, '.forge-kit', 'directive.json');
    fs.writeFileSync(file, JSON.stringify(directive));
    const result = spawnSync(process.execPath, [LINT, '--directive', file, '--context', contextFile, '--raw', 'do the work'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v1 directives remain readable while v2 is current and v3 is rejected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-spec-ver-'));
  try {
    const context = { project_id: 'p1', root: dir, specs: { ui: null, flow: null, data: null, analytics: null } };
    const contextFile = path.join(dir, 'context.json');
    fs.writeFileSync(contextFile, JSON.stringify(context));
    const run = (directive) => {
      const file = path.join(dir, 'directive.json');
      fs.writeFileSync(file, JSON.stringify(directive));
      const result = spawnSync(process.execPath, [LINT, '--directive', file, '--context', contextFile, '--raw', 'do the work'], { encoding: 'utf8' });
      return { status: result.status, json: JSON.parse(result.stdout) };
    };
    assert.equal(run(directiveV(1)).status, 0);
    assert.equal(run(directiveV(2)).status, 0);
    const v3 = run(directiveV(3));
    assert.equal(v3.status, 1);
    assert.ok(v3.json.failures.some((item) => item.includes('schema_version')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('compiler docs define spec citations, conflict blocking and UI token acceptance', () => {
  const skill = fs.readFileSync(path.join(ROOT, 'skills', 'compile-directive', 'SKILL.md'), 'utf8');
  const builder = fs.readFileSync(path.join(ROOT, 'skills', 'compile-directive', 'roles', 'builder.md'), 'utf8');
  const contract = fs.readFileSync(path.join(ROOT, 'skills', 'compile-directive', 'schemas', 'directive.md'), 'utf8');
  for (const text of [skill, builder]) {
    assert.match(text, /BLOCKED: CONFLICT/);
    assert.match(text, /check-tokens\.cjs/);
  }
  assert.match(contract, /spec_refs/);
  assert.match(contract, /directive\.v1\.schema\.json/);
});
