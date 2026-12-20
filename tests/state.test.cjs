'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'state.cjs');

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-state-'));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  const stateFile = path.join(base, 'state.json');
  const env = { ...process.env, FORGE_KIT_STATE_FILE: stateFile };
  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
  const cleanup = () => fs.rmSync(base, { recursive: true, force: true });
  return { base, repo, stateFile, env, run, cleanup };
}

function withSetup(fn) {
  const ctx = setup();
  try {
    return fn(ctx);
  } finally {
    ctx.cleanup();
  }
}

function newMission(run, extra = []) {
  const result = run(
    'new',
    '--project-id',
    'p1',
    '--raw-intent',
    'fix the bug',
    ...extra
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('--help exits 0 for root and subcommands', () => {
  withSetup(({ run }) => {
    const help = run('--help');
    assert.equal(help.status, 0);
    assert.match(help.stdout.toLowerCase(), /usage/);
    for (const sub of ['new', 'set-status', 'resume']) {
      assert.equal(run(sub, '--help').status, 0, sub);
    }
  });
});

test('new creates mission row, directory and one .gitignore entry', () => {
  withSetup(({ run, repo, stateFile }) => {
    const mission = newMission(run, ['--role', 'builder', '--complexity', 'standard']);
    assert.equal(mission.status, 'compiled');
    assert.equal(mission.project_id, 'p1');
    assert.equal(mission.raw_intent, 'fix the bug');
    assert.equal(mission.role, 'builder');
    assert.equal(mission.complexity, 'standard');
    assert.equal(mission.retries, 0);
    assert.ok(mission.directive_path.startsWith('.forge-kit/missions/'));
    assert.ok(mission.report_path.endsWith('/report.json'));
    assert.ok(
      fs.existsSync(path.join(repo, path.dirname(mission.directive_path)))
    );
    const gitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
    assert.deepEqual(gitignore.trim().split(/\r?\n/), ['.forge-kit/']);
    newMission(run);
    const again = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
    assert.equal(again.trim().split(/\r?\n/).filter((line) => line === '.forge-kit/').length, 1);
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(state.schema_version, 1);
    assert.equal(state.missions.length, 2);
  });
});

test('parent id is stored', () => {
  withSetup(({ run }) => {
    const first = newMission(run, ['--role', 'investigator']);
    const second = newMission(run, ['--role', 'builder', '--parent-id', first.id]);
    assert.equal(second.parent_id, first.id);
  });
});

test('set-status updates and rejects bad input', () => {
  withSetup(({ run }) => {
    const mission = newMission(run);
    const ok = run('set-status', mission.id, 'approved');
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout).status, 'approved');
    assert.notEqual(run('set-status', mission.id, 'nonsense').status, 0);
    assert.notEqual(run('set-status', 'missing-id', 'approved').status, 0);
  });
});

test('resume lists only unfinished missions for the project', () => {
  withSetup(({ run }) => {
    const openOne = newMission(run);
    const verified = newMission(run);
    assert.equal(run('set-status', verified.id, 'verified').status, 0);
    const failed = newMission(run);
    assert.equal(run('set-status', failed.id, 'failed').status, 0);
    newMission(run, ['--project-id', 'other']);
    const result = run('resume', '--project-id', 'p1');
    assert.equal(result.status, 0, result.stderr);
    const rows = JSON.parse(result.stdout);
    assert.deepEqual(rows.map((row) => row.id), [openOne.id]);
  });
});

test('new rejects invalid role, complexity and missing arguments', () => {
  withSetup(({ run }) => {
    assert.notEqual(
      run('new', '--project-id', 'p1', '--raw-intent', 'x', '--role', 'wizard').status,
      0
    );
    assert.notEqual(
      run('new', '--project-id', 'p1', '--raw-intent', 'x', '--complexity', 'huge').status,
      0
    );
    assert.notEqual(run('new', '--project-id', 'p1').status, 0);
  });
});
