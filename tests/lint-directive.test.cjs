'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'lint-directive.cjs');
const { lint, validateSchema } = require(SCRIPT);
const SCHEMA = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'skills', 'compile-directive', 'schemas', 'directive.schema.json'), 'utf8')
);

function baseDirective() {
  return {
    schema_version: 2,
    directive_id: '20261220-test',
    title: 'Fix app bug',
    project_id: 'abc123',
    role: 'builder',
    mode: 'existing',
    complexity: 'standard',
    authority: 'scoped_write',
    raw_intent: 'fix the bug in src/app.py',
    objective: 'The bug in src/app.py is fixed.',
    scope_in: ['src/app.py'],
    scope_out: ['src/other.py'],
    actions: ['INSPECT src/app.py', 'FIX src/app.py', 'RUN pytest'],
    constraints: ['PRESERVE the public API'],
    budget: { max_files_changed: 1, max_retries: 1 },
    acceptance: ['Bug is fixed', 'RUN: pytest -> exit 0'],
    acceptance_commands: ['pytest'],
    assumptions: [],
  };
}

const CONTEXT = {
  project_id: 'abc123',
  root: '/home/dev/app',
  branch: 'main',
  dirty: false,
  stack: ['python'],
  commands: { test: 'pytest', build: null, lint: null },
  has_ci: false,
  top_level: ['src', 'tests'],
  candidate_paths: ['src/app.py', 'src/other.py'],
};

const RAW = 'fix the bug in src/app.py but do not touch src/other.py';

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-lint-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(directive, context, raw) {
  return withTemp((dir) => {
    const d = path.join(dir, 'directive.json');
    const c = path.join(dir, 'context.json');
    fs.writeFileSync(d, JSON.stringify(directive));
    fs.writeFileSync(c, JSON.stringify(context));
    return spawnSync(
      process.execPath,
      [SCRIPT, '--directive', d, '--context', c, '--raw', raw],
      { encoding: 'utf8' }
    );
  });
}

test('--help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('valid directive passes', () => {
  const result = runCli(baseDirective(), CONTEXT, RAW);
  assert.equal(result.status, 0, result.stdout);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.pass, true);
  assert.deepEqual(parsed.failures, []);
});

test('invented scope path is rejected', () => {
  const directive = baseDirective();
  directive.scope_in = ['src/app.py', 'src/ghost/module.py'];
  const result = runCli(directive, CONTEXT, RAW);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.failures.some((item) => item.includes('src/ghost/module.py')));
});

test('invented action path is rejected', () => {
  const directive = baseDirective();
  directive.actions = ['INSPECT src/app.py', 'INSPECT src/invented/helper.py'];
  const result = runCli(directive, CONTEXT, RAW);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.failures.some((item) => item.includes('src/invented/helper.py')));
});

test('invented command is rejected', () => {
  const directive = baseDirective();
  directive.acceptance_commands = ['make ghost-test'];
  directive.acceptance = ['RUN: make ghost-test -> exit 0'];
  const result = runCli(directive, CONTEXT, RAW);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.failures.some((item) => item.includes('make ghost-test')));
});

test('path grounded only in raw text passes', () => {
  const context = { ...CONTEXT, candidate_paths: [] };
  const result = runCli(baseDirective(), context, RAW);
  assert.equal(result.status, 0, result.stdout);
});

test('literal secret is rejected and env var reference is allowed', () => {
  const bad = baseDirective();
  bad.constraints = ['PRESERVE behavior', "Use api_key = 'abcd1234efgh5678'"];
  const result = runCli(bad, CONTEXT, RAW);
  assert.equal(result.status, 1);
  assert.ok(JSON.parse(result.stdout).failures.some((item) => item.includes('credential')));

  const good = baseDirective();
  good.constraints = ['PRESERVE behavior', 'Read $API_KEY from the environment'];
  assert.equal(lint(good, CONTEXT, RAW, SCHEMA).length, 0);
});

test('schema_version must be first and equal to 1', () => {
  const directive = baseDirective();
  const reordered = { title: directive.title };
  for (const [key, value] of Object.entries(directive)) {
    if (key !== 'title') reordered[key] = value;
  }
  const failures = lint(reordered, CONTEXT, RAW, SCHEMA);
  assert.ok(failures.some((item) => item.includes('first field')));
});

test('role and authority mismatch fails', () => {
  const directive = baseDirective();
  directive.role = 'investigator';
  const result = runCli(directive, CONTEXT, RAW);
  assert.equal(result.status, 1);
});

test('schema validator rejects bad enum, extra properties and bad max_retries', () => {
  const directive = baseDirective();
  directive.role = 'wizard';
  directive.max_retries = 2;
  directive.extra = true;
  const errors = validateSchema(SCHEMA, directive);
  assert.ok(errors.some((item) => item.includes('role')));
  assert.ok(errors.some((item) => item.includes('extra')));
  const directive2 = baseDirective();
  directive2.budget.max_retries = 2;
  const errors2 = validateSchema(SCHEMA, directive2);
  assert.ok(errors2.some((item) => item.includes('max_retries')));
});

test('schema validator fails closed on unsupported keywords', () => {
  const errors = validateSchema({ type: 'object', allOf: [] }, {});
  assert.ok(errors.some((item) => item.includes('unsupported schema keyword')));
});

function extractBlock(markdown, heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`##\\s+${escaped}[\\s\\S]*?\`\`\`(?:json|text)\\n([\\s\\S]*?)\`\`\``);
  const match = regex.exec(markdown);
  return match ? match[1] : null;
}

test('compiled JSON examples pass schema and grounding lint', () => {
  const dir = path.join(ROOT, 'skills', 'compile-directive', 'examples');
  let checked = 0;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.md')) continue;
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    const raw = extractBlock(text, 'Raw input');
    const contextText = extractBlock(text, 'Context JSON (from gather-context.cjs)');
    const compiled = extractBlock(text, 'Compiled output');
    if (!raw || !contextText || !compiled) continue;
    let directive;
    try {
      directive = JSON.parse(compiled);
    } catch (_) {
      continue;
    }
    const failures = lint(directive, JSON.parse(contextText), raw.trim(), SCHEMA);
    assert.deepEqual(failures, [], `${name}: ${failures.join('; ')}`);
    checked += 1;
  }
  assert.ok(checked >= 7, `checked ${checked}`);
});
