'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.resolve(__dirname, '..', 'skills', 'compile-directive', 'scripts', 'gather-context.cjs');

function run(cwd, args = []) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
}

function git(cwd, args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.email=test@example.com', '-c', 'user.name=Test', ...args],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-gather-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function initRepo(dir) {
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'init']);
}

test('--help exits 0', () => {
  withTemp((dir) => {
    const result = run(dir, ['--help']);
    assert.equal(result.status, 0);
    assert.match(result.stdout.toLowerCase(), /usage/);
  });
});

test('node repo emits stack, commands, project id and candidate paths', () => {
  withTemp((dir) => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        scripts: { test: 'node test.js', build: 'node build.js', lint: 'node lint.js' },
      })
    );
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'checkout.js'), '// checkout\n');
    initRepo(dir);

    const result = run(dir, ['fix the checkout total']);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.ok(data.stack.includes('node'));
    assert.equal(data.commands.test, 'npm run test');
    assert.equal(data.commands.build, 'npm run build');
    assert.equal(data.commands.lint, 'npm run lint');
    assert.equal(data.dirty, false);
    assert.ok(data.branch);
    assert.match(data.project_id, /^[0-9a-f]{40}$/);
    assert.ok(data.candidate_paths.includes('src/checkout.js'));
    assert.ok(data.top_level.includes('src'));
  });
});

test('pnpm lockfile selects pnpm commands and missing script gives null', () => {
  withTemp((dir) => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { test: 'vitest', build: 'tsc' } })
    );
    fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 6\n');
    initRepo(dir);
    const result = run(dir);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(data.commands.test, 'pnpm test');
    assert.equal(data.commands.build, 'pnpm build');
    assert.equal(data.commands.lint, null);
  });
});

test('python repo detects pytest and empty candidates', () => {
  withTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'pyproject.toml'), '[project]\nname = "x"\n');
    initRepo(dir);
    const result = run(dir, ['check the api']);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.ok(data.stack.includes('python'));
    assert.equal(data.commands.test, 'pytest');
    assert.deepEqual(data.candidate_paths, []);
  });
});

test('go repo detects go test', () => {
  withTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'go.mod'), 'module example.com/x\n\ngo 1.22\n');
    initRepo(dir);
    const result = run(dir, ['fix the parser']);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.ok(data.stack.includes('go'));
    assert.equal(data.commands.test, 'go test ./...');
  });
});

test('non-git directory fails soft with valid JSON', () => {
  withTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'hello\n');
    const result = run(dir, ['do something']);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(path.resolve(data.project_id), path.resolve(dir));
    assert.equal(data.branch, null);
    assert.equal(data.dirty, false);
    assert.deepEqual(data.stack, []);
    assert.deepEqual(data.commands, { test: null, build: null, lint: null });
    assert.equal(data.has_ci, false);
    assert.ok(data.top_level.includes('notes.txt'));
    assert.deepEqual(data.candidate_paths, []);
  });
});

test('broken package.json fails soft', () => {
  withTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'package.json'), '{not json');
    const result = run(dir);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(data.commands.test, null);
  });
});

test('no prompt omits candidate_paths', () => {
  withTemp((dir) => {
    const result = run(dir);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(Object.prototype.hasOwnProperty.call(data, 'candidate_paths'), false);
  });
});
