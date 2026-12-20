'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'advise.cjs');

function directive(overrides = {}) {
  return {
    schema_version: 1,
    directive_id: '20261220-drop-legacy',
    title: 'Drop legacy table',
    project_id: 'p1',
    role: 'builder',
    mode: 'existing',
    complexity: 'full',
    authority: 'scoped_write',
    raw_intent: 'drop the table',
    objective: 'Table is dropped',
    scope_in: ['migrations/**'],
    scope_out: [],
    actions: ['INSPECT migrations/001.sql', 'RUN pytest'],
    constraints: ['PRESERVE other tables'],
    budget: { max_files_changed: 2, max_retries: 1 },
    acceptance: ['RUN: pytest -> exit 0'],
    acceptance_commands: ['pytest'],
    assumptions: [],
    ...overrides,
  };
}

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-advise-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function run(dir, data, extra = []) {
  fs.mkdirSync(path.join(dir, '.forge-kit'), { recursive: true });
  const file = path.join(dir, '.forge-kit', 'directive.json');
  fs.writeFileSync(file, JSON.stringify(data));
  return spawnSync(process.execPath, [SCRIPT, '--root', dir, ...extra], {
    encoding: 'utf8',
  });
}

test('--help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('full mission advises two agents with not measured estimates and starts nothing', () => {
  withTemp((dir) => {
    const result = run(dir, directive());
    assert.equal(result.status, 0, result.stderr);
    const advice = JSON.parse(result.stdout);
    assert.equal(advice.agent_count, 2);
    assert.deepEqual(
      advice.agents.map((agent) => agent.name),
      ['executor', 'verifier']
    );
    assert.equal(advice.estimate.time, 'not measured');
    assert.equal(advice.estimate.cost, 'not measured');
    assert.equal(advice.starts_nothing, true);
    assert.ok(Array.isArray(advice.plan) && advice.plan.length >= 4);
    assert.ok(advice.plan.some((step) => step.includes('worktree')));
    assert.ok(advice.questions.length >= 3);
    assert.ok(advice.questions.some((q) => q.includes('2 agent')));
    assert.deepEqual(fs.readdirSync(path.join(dir, '.forge-kit')), ['directive.json']);
  });
});

test('standard mission advises one agent', () => {
  withTemp((dir) => {
    const result = run(dir, directive({ complexity: 'standard' }));
    assert.equal(result.status, 0, result.stderr);
    const advice = JSON.parse(result.stdout);
    assert.equal(advice.agent_count, 1);
    assert.equal(advice.agents[0].name, 'executor');
    assert.equal(advice.starts_nothing, true);
  });
});

test('missing directive exits nonzero', () => {
  withTemp((dir) => {
    const result = spawnSync(process.execPath, [SCRIPT, '--root', dir], {
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cannot read directive/);
  });
});

test('invalid directive schema exits nonzero', () => {
  withTemp((dir) => {
    const result = run(dir, directive({ role: 'wizard' }));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /invalid directive/);
  });
});
