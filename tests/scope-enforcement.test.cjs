'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const VERIFY = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'verify.cjs');
const STATE = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'state.cjs');

function git(cwd, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.email=test@example.com', '-c', 'user.name=Test', ...args],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function setup(scopeOut = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-scope-enf-'));
  fs.writeFileSync(path.join(dir, '.gitignore'), '.forge-kit/\n');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'app.py'), 'x = 1\n');
  fs.writeFileSync(path.join(dir, 'src', 'extra.py'), 'y = 2\n');
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'init']);
  const stateFile = path.join(dir, '..', path.basename(dir) + '-state.json');
  const env = { ...process.env, FORGE_KIT_STATE_FILE: stateFile, FORGE_KIT_LOCK_TIMEOUT_MS: '200' };
  const run = (script, args) =>
    spawnSync(process.execPath, [script, ...args], { cwd: dir, env, encoding: 'utf8' });
  const state = (args) => run(STATE, args);
  const newResult = state(['new', '--project-id', 'p1', '--raw-intent', 'fix', '--scope-in', 'src/app.py']);
  assert.equal(newResult.status, 0, newResult.stderr);
  const mission = JSON.parse(newResult.stdout);
  const directivePath = path.join(dir, mission.directive_path);
  const reportPath = path.join(dir, mission.report_path);

  function writeDirective(overrides = {}) {
    const directive = {
      schema_version: 1,
      directive_id: 'd-scope',
      title: 'Scope check',
      project_id: 'p1',
      role: 'builder',
      mode: 'existing',
      complexity: 'standard',
      authority: 'scoped_write',
      raw_intent: 'fix',
      objective: 'fixed',
      scope_in: ['src/app.py'],
      scope_out: scopeOut,
      actions: ['FIX src/app.py'],
      constraints: [],
      budget: { max_files_changed: 1, max_retries: 1 },
      acceptance: ['done'],
      acceptance_commands: [],
      assumptions: [],
      ...overrides,
    };
    fs.mkdirSync(path.dirname(directivePath), { recursive: true });
    fs.writeFileSync(directivePath, JSON.stringify(directive));
  }
  function writeReport(files) {
    fs.writeFileSync(
      reportPath,
      JSON.stringify({
        schema_version: 1,
        directive_id: 'd-scope',
        status: 'done',
        files_modified: files,
        commands_run: [],
        findings: [],
        outstanding: [],
      })
    );
  }
  function verify() {
    const result = run(VERIFY, ['--root', dir, '--directive', directivePath, '--report', reportPath]);
    return { status: result.status, json: JSON.parse(result.stdout), stderr: result.stderr };
  }
  function cleanup() {
    try { fs.rmSync(stateFile, { force: true }); } catch (_) { /* ignore */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { dir, mission, directivePath, reportPath, state, writeDirective, writeReport, verify, cleanup };
}

test('pending scope amendment fails verification with the required message', () => {
  const ctx = setup();
  try {
    fs.appendFileSync(path.join(ctx.dir, 'src', 'app.py'), '\n# changed\n');
    ctx.writeDirective();
    ctx.writeReport(['src/app.py']);
    const proposed = ctx.state([
      'propose-scope', '--mission', ctx.mission.id,
      '--add-in', 'src/extra.py', '--reason', 'need extra file',
    ]);
    assert.equal(proposed.status, 0, proposed.stderr);
    const result = ctx.verify();
    assert.equal(result.status, 1);
    assert.ok(
      result.json.failures.includes('BLOCKED: PENDING SCOPE AMENDMENT am-1. Approve or reject it.'),
      JSON.stringify(result.json.failures)
    );
  } finally {
    ctx.cleanup();
  }
});

test('approved add-in amendment widens scope and verify reports the amendment used', () => {
  const ctx = setup();
  try {
    fs.appendFileSync(path.join(ctx.dir, 'src', 'extra.py'), '\n# changed\n');
    ctx.writeDirective();
    ctx.writeReport(['src/extra.py']);
    const proposed = ctx.state([
      'propose-scope', '--mission', ctx.mission.id,
      '--add-in', 'src/extra.py', '--reason', 'extra file belongs to the fix',
    ]);
    assert.equal(proposed.status, 0, proposed.stderr);
    const approved = ctx.state([
      'approve-scope', '--mission', ctx.mission.id,
      '--amendment', 'am-1', '--confirmed-by-human',
    ]);
    assert.equal(approved.status, 0, approved.stderr);
    const result = ctx.verify();
    assert.equal(result.status, 0, JSON.stringify(result.json));
    assert.deepEqual(result.json.used_amendments, ['am-1']);
    const verifyResult = path.join(ctx.dir, '.forge-kit', 'missions', ctx.mission.id, 'verify-result.json');
    assert.ok(fs.existsSync(verifyResult));
    const stored = JSON.parse(fs.readFileSync(verifyResult, 'utf8'));
    assert.equal(stored.pass, true);
    assert.equal(stored.mission_id, ctx.mission.id);
  } finally {
    ctx.cleanup();
  }
});

test('approved remove-out amendment relaxes a forbidden pattern', () => {
  const ctx = setup(['src/extra.py']);
  try {
    fs.appendFileSync(path.join(ctx.dir, 'src', 'extra.py'), '\n# changed\n');
    ctx.writeDirective({ scope_in: ['src/**'] });
    ctx.writeReport(['src/extra.py']);
    // Without the amendment the file is forbidden.
    let result = ctx.verify();
    assert.equal(result.status, 1);
    assert.ok(
      result.json.failures.some((item) =>
        item.includes('BLOCKED: OUT OF SCOPE src/extra.py. Propose a scope amendment or drop the change.')
      ),
      JSON.stringify(result.json.failures)
    );
    ctx.state([
      'propose-scope', '--mission', ctx.mission.id,
      '--remove-out', 'src/extra.py', '--reason', 'extra is now in scope',
    ]);
    ctx.state([
      'approve-scope', '--mission', ctx.mission.id,
      '--amendment', 'am-1', '--confirmed-by-human',
    ]);
    result = ctx.verify();
    assert.equal(result.status, 0, JSON.stringify(result.json));
    assert.deepEqual(result.json.used_amendments, ['am-1']);
  } finally {
    ctx.cleanup();
  }
});

test('changed file outside effective scope fails with the required message and no verify pass', () => {
  const ctx = setup();
  try {
    fs.appendFileSync(path.join(ctx.dir, 'src', 'extra.py'), '\n# changed\n');
    ctx.writeDirective();
    ctx.writeReport(['src/extra.py']);
    const result = ctx.verify();
    assert.equal(result.status, 1);
    assert.ok(
      result.json.failures.includes(
        'BLOCKED: OUT OF SCOPE src/extra.py. Propose a scope amendment or drop the change.'
      ),
      JSON.stringify(result.json.failures)
    );
    const verifyResult = path.join(ctx.dir, '.forge-kit', 'missions', ctx.mission.id, 'verify-result.json');
    assert.equal(JSON.parse(fs.readFileSync(verifyResult, 'utf8')).pass, false);
  } finally {
    ctx.cleanup();
  }
});

test('state accepts verified only after verify.cjs writes a passing result for the mission', () => {
  const ctx = setup();
  try {
    fs.appendFileSync(path.join(ctx.dir, 'src', 'app.py'), '\n# changed\n');
    ctx.writeDirective();
    ctx.writeReport(['src/app.py']);
    assert.equal(ctx.state(['set-status', ctx.mission.id, 'approved']).status, 0);
    assert.equal(ctx.state(['set-status', ctx.mission.id, 'running']).status, 0);
    // No verify result yet: verified is rejected.
    let res = ctx.state(['set-status', ctx.mission.id, 'verified']);
    assert.notEqual(res.status, 0);
    const verified = ctx.verify();
    assert.equal(verified.status, 0, JSON.stringify(verified.json));
    res = ctx.state(['set-status', ctx.mission.id, 'verified']);
    assert.equal(res.status, 0, res.stderr);
    const mission = JSON.parse(res.stdout);
    assert.equal(mission.status, 'verified');
    assert.equal(mission.verify_result_path, `.forge-kit/missions/${ctx.mission.id}/verify-result.json`);
  } finally {
    ctx.cleanup();
  }
});
