'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'skills', 'compile-directive', 'scripts', 'verify.cjs');

function git(cwd, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.email=test@example.com', '-c', 'user.name=Test', ...args],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function makeDirective(overrides = {}) {
  return {
    schema_version: 1,
    directive_id: 'd1',
    title: 'Fix app',
    project_id: 'p1',
    role: 'builder',
    mode: 'existing',
    complexity: 'standard',
    authority: 'scoped_write',
    raw_intent: 'fix src/app.py',
    objective: 'src/app.py is fixed',
    scope_in: ['src/app.py', 'src/new.py'],
    scope_out: ['src/forbidden.py'],
    actions: ['FIX src/app.py'],
    constraints: [],
    budget: { max_files_changed: 1, max_retries: 1 },
    acceptance: ['RUN: git --version -> exit 0'],
    acceptance_commands: ['git --version'],
    assumptions: [],
    ...overrides,
  };
}

function makeReport(overrides = {}) {
  return {
    schema_version: 1,
    directive_id: 'd1',
    status: 'done',
    files_modified: [],
    commands_run: [],
    findings: [],
    outstanding: [],
    ...overrides,
  };
}

function withRepo(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-verify-'));
  try {
    fs.writeFileSync(path.join(dir, '.gitignore'), '.forge-kit/\n');
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'app.py'), 'x = 1\n');
    fs.writeFileSync(path.join(dir, 'src', 'forbidden.py'), 'y = 2\n');
    fs.writeFileSync(path.join(dir, 'src', 'other.py'), 'z = 3\n');
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'init']);
    fs.mkdirSync(path.join(dir, '.forge-kit'), { recursive: true });
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runVerify(dir, directive, report, extraArgs = []) {
  fs.writeFileSync(path.join(dir, '.forge-kit', 'directive.json'), JSON.stringify(directive));
  fs.writeFileSync(path.join(dir, '.forge-kit', 'report.json'), JSON.stringify(report));
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--root', dir, ...extraArgs],
    { encoding: 'utf8' }
  );
  return { status: result.status, json: JSON.parse(result.stdout) };
}

function modify(dir, rel, text = '\n# changed\n') {
  fs.appendFileSync(path.join(dir, rel), text);
}

test('--help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('passing case writes baseline and later run matches', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    const report = makeReport({ files_modified: ['src/app.py'] });
    const first = runVerify(dir, makeDirective(), report);
    assert.equal(first.status, 0, JSON.stringify(first.json));
    assert.equal(first.json.pass, true);
    assert.equal(first.json.baseline.status, 'written');
    const baseline = JSON.parse(
      fs.readFileSync(path.join(dir, '.forge-kit', 'baseline.json'), 'utf8')
    );
    assert.equal(baseline.schema_version, 1);
    assert.equal(baseline.directive_id, 'd1');
    assert.match(baseline.files['src/app.py'].sha256, /^[0-9a-f]{64}$/);

    const second = runVerify(dir, makeDirective(), report);
    assert.equal(second.status, 0);
    assert.equal(second.json.baseline.status, 'matched');
  });
});

test('baseline drift fails until --update-baseline', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    const report = makeReport({ files_modified: ['src/app.py'] });
    assert.equal(runVerify(dir, makeDirective(), report).status, 0);
    modify(dir, 'src/app.py', '\n# more\n');
    const drifted = runVerify(dir, makeDirective(), report);
    assert.equal(drifted.status, 1);
    assert.ok(drifted.json.failures.some((item) => item.includes('baseline drift')));
    const updated = runVerify(dir, makeDirective(), report, ['--update-baseline']);
    assert.equal(updated.status, 0, JSON.stringify(updated.json));
    assert.equal(updated.json.baseline.status, 'written');
  });
});

test('claimed vs actual mismatch fails', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    const result = runVerify(dir, makeDirective(), makeReport({ files_modified: [] }));
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('claimed vs actual')));
  });
});

test('extra claim is a mismatch', () => {
  withRepo((dir) => {
    const result = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/app.py'] })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('claimed vs actual')));
  });
});

test('out of scope file fails', () => {
  withRepo((dir) => {
    modify(dir, 'src/other.py');
    const result = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/other.py'] })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('BLOCKED: OUT OF SCOPE src/other.py. Propose a scope amendment or drop the change.')));
  });
});

test('forbidden path fails', () => {
  withRepo((dir) => {
    modify(dir, 'src/forbidden.py');
    const result = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/forbidden.py'] })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('BLOCKED: OUT OF SCOPE src/forbidden.py. Propose a scope amendment or drop the change.')));
  });
});

test('over budget diff fails', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    fs.writeFileSync(path.join(dir, 'src', 'new.py'), 'new = true\n');
    const result = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/app.py', 'src/new.py'] })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('budget exceeded')));
  });
});

test('read only role that modified files fails', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    const result = runVerify(
      dir,
      makeDirective({ role: 'investigator', authority: 'read_only' }),
      makeReport({ files_modified: ['src/app.py'] })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('read-only role modified files')));
  });
});

test('failing acceptance command fails', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    const directive = makeDirective({
      acceptance: ['RUN: git rev-parse --verify no-such-ref-xyz -> exit 0'],
      acceptance_commands: ['git rev-parse --verify no-such-ref-xyz'],
    });
    const result = runVerify(
      dir,
      directive,
      makeReport({ files_modified: ['src/app.py'] })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('acceptance command failed')));
  });
});

test('secret in diff is rejected', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py', '\napi_key = "abcd1234efgh5678"\n');
    const result = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/app.py'] })
    );
    assert.equal(result.status, 1);
    assert.ok(result.json.failures.some((item) => item.includes('credential')));
  });
});

test('report schema and status are enforced', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    const badStatus = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/app.py'], status: 'blocked' })
    );
    assert.equal(badStatus.status, 1);
    assert.ok(badStatus.json.failures.some((item) => item.includes('status is not done')));

    const extra = makeReport({ files_modified: ['src/app.py'], extra: true });
    const badSchema = runVerify(dir, makeDirective(), extra);
    assert.equal(badSchema.status, 1);
    assert.ok(badSchema.json.failures.some((item) => item.includes('report schema')));

    const mismatch = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/app.py'], directive_id: 'other' })
    );
    assert.equal(mismatch.status, 1);
    assert.ok(mismatch.json.failures.some((item) => item.includes('directive_id')));
  });
});

test('.forge-kit files are ignored by the diff check', () => {
  withRepo((dir) => {
    modify(dir, 'src/app.py');
    fs.writeFileSync(path.join(dir, '.forge-kit', 'report.json'), '{}\n');
    const result = runVerify(
      dir,
      makeDirective(),
      makeReport({ files_modified: ['src/app.py'] })
    );
    assert.equal(result.status, 0, JSON.stringify(result.json));
    assert.ok(!result.json.changed_files.includes('.forge-kit/report.json'));
  });
});
