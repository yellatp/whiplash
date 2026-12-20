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
  const env = { ...process.env, FORGE_KIT_STATE_FILE: stateFile, FORGE_KIT_LOCK_TIMEOUT_MS: '200' };
  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, env, encoding: 'utf8' });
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
  const result = run('new', '--project-id', 'p1', '--raw-intent', 'fix the bug', ...extra);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function writeVerifyResult(repo, mission, pass = true, extra = {}) {
  const file = path.join(repo, path.dirname(mission.directive_path), 'verify-result.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ schema_version: 1, mission_id: mission.id, pass, ...extra }));
  return file;
}

function move(run, mission, to, extra = []) {
  return run('set-status', mission.id, to, ...extra);
}

test('--help exits 0 for root and every command', () => {
  withSetup(({ run }) => {
    assert.equal(run().status === 0 || run().status === 2, true);
    assert.equal(run('--help').status, 0);
    for (const sub of ['new', 'show', 'list', 'set-status', 'resume', 'propose-scope', 'approve-scope', 'reject-scope']) {
      const result = run(sub, '--help');
      assert.equal(result.status, 0, sub + ': ' + result.stderr);
      assert.match(result.stdout.toLowerCase(), /usage/);
    }
  });
});

test('new stores the full mission record, scope, budget, history and one ignore entry', () => {
  withSetup(({ run, repo, stateFile }) => {
    const mission = newMission(run, [
      '--role', 'builder',
      '--complexity', 'standard',
      '--scope-in', 'src/**',
      '--scope-in', 'tests/**',
      '--scope-out', 'src/auth/**',
      '--max-files-changed', '3',
      '--max-retries', '1',
    ]);
    assert.equal(mission.status, 'compiled');
    assert.equal(mission.project_id, 'p1');
    assert.equal(mission.raw_intent, 'fix the bug');
    assert.equal(mission.role, 'builder');
    assert.equal(mission.complexity, 'standard');
    assert.equal(mission.retries, 0);
    assert.deepEqual(mission.scope_in, ['src/**', 'tests/**']);
    assert.deepEqual(mission.scope_out, ['src/auth/**']);
    assert.deepEqual(mission.budget, { max_files_changed: 3, max_retries: 1 });
    assert.deepEqual(mission.scope_amendments, []);
    assert.deepEqual(mission.history, []);
    assert.ok(fs.existsSync(path.join(repo, path.dirname(mission.directive_path))));
    const gitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
    assert.deepEqual(gitignore.trim().split(/\r?\n/), ['.forge-kit/']);
    newMission(run);
    const again = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
    assert.equal(again.trim().split(/\r?\n/).filter((line) => line === '.forge-kit/').length, 1);
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(state.schema_version, 1);
    assert.equal(state.missions.length, 2);
    assert.equal(fs.readdirSync(path.dirname(stateFile)).some((name) => name.endsWith('.tmp') || name.endsWith('.lock')), false);
  });
});

test('show and list read missions with optional filters', () => {
  withSetup(({ run }) => {
    const first = newMission(run);
    const second = newMission(run, ['--project-id', 'p2']);
    const shown = run('show', first.id);
    assert.equal(shown.status, 0, shown.stderr);
    assert.equal(JSON.parse(shown.stdout).id, first.id);
    assert.equal(run('show', 'missing-id').status, 1);
    const all = JSON.parse(run('list').stdout);
    assert.equal(all.length, 2);
    const filtered = JSON.parse(run('list', '--project-id', 'p2').stdout);
    assert.deepEqual(filtered.map((m) => m.id), [second.id]);
    const byStatus = JSON.parse(run('list', '--status', 'approved').stdout);
    assert.equal(byStatus.length, 0);
  });
});

test('every legal transition succeeds and appends history with reason', () => {
  withSetup(({ run, repo }) => {
    // compiled -> approved -> running -> verified
    let m = newMission(run);
    let res = move(run, m, 'approved');
    assert.equal(res.status, 0, res.stderr);
    m = JSON.parse(res.stdout);
    assert.deepEqual(m.history[0].from, 'compiled');
    assert.deepEqual(m.history[0].to, 'approved');
    res = move(run, m, 'running');
    assert.equal(res.status, 0, res.stderr);
    m = JSON.parse(res.stdout);
    assert.equal(m.retries, 0);
    writeVerifyResult(repo, m, true);
    res = move(run, m, 'verified');
    assert.equal(res.status, 0, res.stderr);
    m = JSON.parse(res.stdout);
    assert.equal(m.status, 'verified');
    assert.equal(m.verify_result_path.endsWith('verify-result.json'), true);
    assert.equal(m.history.length, 3);

    // compiled -> blocked -> compiled
    let b = newMission(run);
    res = move(run, b, 'blocked', ['--reason', 'rejected by human']);
    assert.equal(res.status, 0, res.stderr);
    b = JSON.parse(res.stdout);
    assert.equal(b.history[0].reason, 'rejected by human');
    assert.equal(move(run, b, 'compiled').status, 0);

    // approved -> blocked; running -> failed; failed -> running; running -> blocked
    let f = newMission(run);
    f = JSON.parse(move(run, f, 'approved').stdout);
    assert.equal(move(run, f, 'blocked').status, 0);
    let r = newMission(run);
    r = JSON.parse(move(run, r, 'approved').stdout);
    r = JSON.parse(move(run, r, 'running').stdout);
    r = JSON.parse(move(run, r, 'failed').stdout);
    res = move(run, r, 'running');
    assert.equal(res.status, 0, res.stderr);
    r = JSON.parse(res.stdout);
    assert.equal(r.retries, 1);
    assert.equal(move(run, r, 'blocked').status, 0);
  });
});

test('every illegal transition is rejected with the required format', () => {
  const illegal = [
    ['compiled', 'running'],
    ['compiled', 'verified'],
    ['compiled', 'failed'],
    ['approved', 'verified'],
    ['approved', 'failed'],
    ['approved', 'compiled'],
    ['running', 'approved'],
    ['running', 'compiled'],
    ['failed', 'verified'],
    ['failed', 'compiled'],
    ['blocked', 'approved'],
    ['blocked', 'running'],
    ['blocked', 'verified'],
  ];
  const chains = {
    compiled: [],
    approved: ['approved'],
    running: ['approved', 'running'],
    failed: ['approved', 'running', 'failed'],
    blocked: ['blocked'],
  };
  for (const [from, to] of illegal) {
    withSetup(({ run }) => {
      let m = newMission(run);
      for (const step of chains[from]) m = JSON.parse(move(run, m, step).stdout);
      assert.equal(m.status, from);
      const res = move(run, m, to);
      assert.notEqual(res.status, 0, `${from} -> ${to}`);
      assert.ok(res.stderr.includes(`REJECTED: illegal transition ${from} -> ${to}.`), res.stderr);
    });
  }
  // verified is terminal
  withSetup(({ run, repo }) => {
    let m = newMission(run);
    m = JSON.parse(move(run, m, 'approved').stdout);
    m = JSON.parse(move(run, m, 'running').stdout);
    writeVerifyResult(repo, m, true);
    m = JSON.parse(move(run, m, 'verified').stdout);
    for (const to of ['compiled', 'approved', 'running', 'failed', 'blocked', 'verified']) {
      const res = move(run, m, to);
      assert.notEqual(res.status, 0, `verified -> ${to}`);
      assert.ok(res.stderr.includes(`REJECTED: illegal transition verified -> ${to}.`), res.stderr);
    }
  });
});

test('retry limit blocks a second failed -> running transition', () => {
  withSetup(({ run }) => {
    let m = newMission(run);
    m = JSON.parse(move(run, m, 'approved').stdout);
    m = JSON.parse(move(run, m, 'running').stdout);
    m = JSON.parse(move(run, m, 'failed').stdout);
    m = JSON.parse(move(run, m, 'running').stdout);
    assert.equal(m.retries, 1);
    m = JSON.parse(move(run, m, 'failed').stdout);
    const res = move(run, m, 'running');
    assert.notEqual(res.status, 0);
    assert.ok(res.stderr.includes('REJECTED: illegal transition failed -> running.'));
    const resumed = JSON.parse(run('resume', '--project-id', 'p1').stdout);
    const row = resumed.find((item) => item.id === m.id);
    assert.deepEqual(row.next_transitions, ['blocked']);
  });
});

test('resume lists unfinished missions with legal next transitions', () => {
  withSetup(({ run, repo }) => {
    const compiled = newMission(run);
    const verified = newMission(run);
    let v = verified;
    v = JSON.parse(move(run, v, 'approved').stdout);
    v = JSON.parse(move(run, v, 'running').stdout);
    writeVerifyResult(repo, v, true);
    v = JSON.parse(move(run, v, 'verified').stdout);
    const failed = newMission(run);
    let f = JSON.parse(move(run, failed, 'approved').stdout);
    f = JSON.parse(move(run, f, 'running').stdout);
    f = JSON.parse(move(run, f, 'failed').stdout);
    newMission(run, ['--project-id', 'other']);
    const rows = JSON.parse(run('resume', '--project-id', 'p1').stdout);
    assert.deepEqual(rows.map((row) => row.id).sort(), [compiled.id, failed.id].sort());
    const compiledRow = rows.find((row) => row.id === compiled.id);
    assert.deepEqual(compiledRow.next_transitions, ['approved', 'blocked']);
    const failedRow = rows.find((row) => row.id === failed.id);
    assert.deepEqual(failedRow.next_transitions, ['running', 'blocked']);
  });
});

test('verified requires a passing verify-result for this mission', () => {
  withSetup(({ run, repo }) => {
    let m = newMission(run);
    m = JSON.parse(move(run, m, 'approved').stdout);
    m = JSON.parse(move(run, m, 'running').stdout);
    let res = move(run, m, 'verified');
    assert.notEqual(res.status, 0);
    assert.ok(res.stderr.includes('BLOCKED: MISSING verify_result. Supply verify_result and re-run.'));
    writeVerifyResult(repo, m, false);
    res = move(run, m, 'verified');
    assert.notEqual(res.status, 0);
    writeVerifyResult(repo, m, true, { mission_id: 'other' });
    res = move(run, m, 'verified');
    assert.notEqual(res.status, 0);
    writeVerifyResult(repo, m, true);
    res = move(run, m, 'verified');
    assert.equal(res.status, 0, res.stderr);
  });
});

test('corrupt state record fails with a message and does not guess', () => {
  withSetup(({ run, stateFile }) => {
    fs.writeFileSync(stateFile, '{not json');
    const res = run('list');
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /corrupt state file/);
  });
});

test('lock collision fails cleanly and releases no other process lock', () => {
  withSetup(({ run, stateFile }) => {
    const lock = `${stateFile}.lock`;
    fs.writeFileSync(lock, '99999\n');
    const res = run('new', '--project-id', 'p1', '--raw-intent', 'x');
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /state is locked by another process/);
    assert.equal(fs.existsSync(lock), true);
    fs.unlinkSync(lock);
    const ok = run('new', '--project-id', 'p1', '--raw-intent', 'x');
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(fs.existsSync(lock), false);
  });
});

test('scope amendments: propose, approve with human confirmation, reject, illegal repeats', () => {
  withSetup(({ run }) => {
    const mission = newMission(run, ['--scope-in', 'src/**']);
    const proposed = run('propose-scope', '--mission', mission.id, '--add-in', 'tests/**', '--remove-out', 'src/auth/**', '--reason', 'test file needs an edit');
    assert.equal(proposed.status, 0, proposed.stderr);
    const amendments = JSON.parse(proposed.stdout);
    assert.equal(amendments.id, 'am-1');
    assert.equal(amendments.status, 'pending');
    let shown = JSON.parse(run('show', mission.id).stdout);
    assert.equal(shown.status, 'compiled');
    assert.deepEqual(shown.scope_in, ['src/**']);
    assert.equal(shown.scope_amendments.length, 1);
    assert.equal(shown.scope_amendments[0].status, 'pending');

    let noFlag = run('approve-scope', '--mission', mission.id, '--amendment', 'am-1');
    assert.notEqual(noFlag.status, 0);
    const approved = run('approve-scope', '--mission', mission.id, '--amendment', 'am-1', '--confirmed-by-human');
    assert.equal(approved.status, 0, approved.stderr);
    assert.equal(JSON.parse(approved.stdout).status, 'approved');
    assert.equal(JSON.parse(approved.stdout).confirmed_by_human, true);
    const repeat = run('approve-scope', '--mission', mission.id, '--amendment', 'am-1', '--confirmed-by-human');
    assert.notEqual(repeat.status, 0);
    assert.match(repeat.stderr, /REJECTED: illegal transition approved -> approved\./);

    const second = JSON.parse(run('propose-scope', '--mission', mission.id, '--remove-out', 'src/legacy/**', '--reason', 'legacy removed').stdout);
    assert.equal(second.id, 'am-2');
    const rejected = run('reject-scope', '--mission', mission.id, '--amendment', 'am-2', '--reason', 'too wide');
    assert.equal(rejected.status, 0, rejected.stderr);
    assert.equal(JSON.parse(rejected.stdout).status, 'rejected');
    assert.equal(JSON.parse(rejected.stdout).confirmed_by_human, false);
  });
});
