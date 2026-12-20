#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: gather-context.cjs [prompt] [--root <dir>]

Emit deterministic repository facts as JSON. No LLM, no network.
Fields: project_id, root, branch, dirty, stack, commands, has_ci, top_level,
and candidate_paths when a prompt is supplied. Fails soft on non-git folders.`;

function sh(args, cwd) {
  const result = spawnSync(args[0], args.slice(1), {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  if (result.error || result.status !== 0) return null;
  return (result.stdout || '').trim();
}

function gather(prompt, start) {
  const startDir = path.resolve(start || process.cwd());
  const top = sh(['git', 'rev-parse', '--show-toplevel'], startDir);
  const root = top ? path.resolve(top) : startDir;
  const exists = (name) => {
    try {
      return fs.existsSync(path.join(root, name));
    } catch (_) {
      return false;
    }
  };

  const rootCommit = sh(['git', 'rev-list', '--max-parents=0', 'HEAD'], root);
  const remote = sh(['git', 'remote', 'get-url', 'origin'], root);
  const projectId =
    (rootCommit ? rootCommit.split(/\r?\n/)[0] : null) || remote || root;

  const stack = [];
  let testCmd = null;
  let buildCmd = null;
  let lintCmd = null;

  if (exists('package.json')) {
    let pkg = {};
    try {
      pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    } catch (_) {
      pkg = {};
    }
    const scripts =
      pkg && typeof pkg === 'object' && pkg.scripts && typeof pkg.scripts === 'object'
        ? pkg.scripts
        : {};
    stack.push('node');
    let runner = 'npm run';
    if (exists('pnpm-lock.yaml')) runner = 'pnpm';
    else if (exists('yarn.lock')) runner = 'yarn';
    testCmd = Object.prototype.hasOwnProperty.call(scripts, 'test')
      ? `${runner} test`
      : null;
    buildCmd = Object.prototype.hasOwnProperty.call(scripts, 'build')
      ? `${runner} build`
      : null;
    lintCmd = Object.prototype.hasOwnProperty.call(scripts, 'lint')
      ? `${runner} lint`
      : null;
  }

  if (exists('pyproject.toml') || exists('pytest.ini') || exists('setup.py')) {
    stack.push('python');
    testCmd = testCmd || 'pytest';
  }
  if (exists('go.mod')) {
    stack.push('go');
    testCmd = testCmd || 'go test ./...';
  }
  if (exists('Cargo.toml')) {
    stack.push('rust');
    testCmd = testCmd || 'cargo test';
  }

  const rawDirty = sh(['git', 'status', '--porcelain'], root);
  let topLevel = [];
  try {
    topLevel = fs
      .readdirSync(root)
      .filter((name) => !name.startsWith('.'))
      .sort()
      .slice(0, 40);
  } catch (_) {
    topLevel = [];
  }

  const ctx = {
    project_id: projectId,
    root,
    branch: sh(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], root),
    dirty: Boolean(rawDirty),
    stack,
    commands: { test: testCmd, build: buildCmd, lint: lintCmd },
    has_ci: exists('.github/workflows') || exists('.gitlab-ci.yml'),
    top_level: topLevel,
  };

  if (prompt !== undefined && prompt !== null) {
    const words = prompt
      .replace(/\//g, ' ')
      .split(/\s+/)
      .map((word) => word.toLowerCase())
      .filter((word) => word.length > 3);
    const tracked = (sh(['git', 'ls-files'], root) || '').split(/\r?\n/).filter(Boolean);
    ctx.candidate_paths = tracked
      .filter((file) => words.some((word) => file.toLowerCase().includes(word)))
      .slice(0, 15);
  }

  return ctx;
}

function parseArgs(argv) {
  const args = { prompt: undefined, root: undefined, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--root') {
      i += 1;
      if (i >= argv.length) throw new Error('--root requires a directory');
      args.root = argv[i];
    } else if (args.prompt === undefined) args.prompt = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  process.stdout.write(`${JSON.stringify(gather(args.prompt, args.root), null, 2)}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { gather };
