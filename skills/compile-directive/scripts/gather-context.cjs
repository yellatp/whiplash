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

function summarizeSpec(studio, data) {
  const s = (data && data.selections) || {};
  if (studio === 'ui') {
    return `UI spec: artDirection=${s.artDirection || '?'}, color=${s.color || '?'}, typography=${s.typography || '?'}`;
  }
  if (studio === 'flow') {
    return `Flow spec: ${(s.screens || []).length} screens, ${(s.transitions || []).length} transitions, ${(s.features || []).length} features, ${(s.roles || []).length} roles`;
  }
  if (studio === 'data') {
    return `Data spec: storage=${s.storage || '?'}, ${(s.entities || []).length} entities, ${(s.accessPatterns || []).length} access patterns, apiStyle=${s.apiStyle || '?'}`;
  }
  return `Analytics spec: ${(s.events || []).length} events, ${(s.dashboards || []).length} dashboards, placement=${s.placement || '?'}`;
}

function loadSpecs(root) {
  const result = { ui: null, flow: null, data: null, analytics: null };
  let validate = null;
  try {
    const core = path.resolve(__dirname, '..', '..', '..', 'studios', 'shared', 'core', 'validate.js');
    validate = require(core).validateSchema;
  } catch (_) {
    validate = null;
  }
  let specsDir = '.whiplash/specs';
  try {
    const brand = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'project.json'), 'utf8')
    );
    if (brand.specs_dir) specsDir = brand.specs_dir;
  } catch (_) {
    // Default specs directory when project.json is unavailable.
  }
  const defs = [
    ['ui', 'ui-spec.json', 'ui-spec.schema.json'],
    ['flow', 'flow-spec.json', 'flow-spec.schema.json'],
    ['data', 'data-spec.json', 'data-spec.schema.json'],
    ['analytics', 'analytics-spec.json', 'analytics-spec.schema.json'],
  ];
  const crypto = require('node:crypto');
  for (const [studio, filename, schemaFile] of defs) {
    const file = path.join(root, specsDir, filename);
    if (!fs.existsSync(file)) continue;
    const bytes = fs.readFileSync(file);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const relPath = path.relative(root, file).split(path.sep).join('/');
    let data;
    try {
      data = JSON.parse(bytes.toString('utf8'));
    } catch (error) {
      result[studio] = {
        path: relPath,
        schema_version: null,
        sha256,
        summary: `Invalid ${studio} spec: ${error.message}`,
        valid: false,
        errors: [error.message],
      };
      continue;
    }
    const errors = [];
    if (validate) {
      try {
        const schemaCandidates = [
          path.resolve(__dirname, '..', '..', '..', 'studios', studio, 'schema', schemaFile),
          path.resolve(__dirname, '..', '..', '..', 'schemas', schemaFile),
        ];
        const schemaPath = schemaCandidates.find((candidate) => fs.existsSync(candidate));
        if (!schemaPath) throw new Error(`schema not found: ${schemaFile}`);
        const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
        errors.push(...validate(schema, data));
      } catch (error) {
        errors.push(`schema check unavailable: ${error.message}`);
      }
    }
    result[studio] = {
      path: relPath,
      schema_version: data && data.schema_version !== undefined ? data.schema_version : null,
      sha256,
      summary: errors.length === 0 ? summarizeSpec(studio, data) : `Invalid ${studio} spec: ${errors.length} schema error(s)`,
      valid: errors.length === 0,
    };
    if (errors.length > 0) result[studio].errors = errors;
  }
  return result;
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
    specs: loadSpecs(root),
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
