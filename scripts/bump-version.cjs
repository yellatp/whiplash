#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: bump-version.cjs [patch|minor|major|x.y.z] [--root <dir>] [--dry-run]

Update the version in package.json, .claude-plugin/plugin.json,
.claude-plugin/marketplace.json and .codex-plugin/plugin.json when present.
Default bump is patch. Prints a JSON summary. Publishes nothing.`;

function bumpVersion(current, spec) {
  if (/^\d+\.\d+\.\d+$/.test(spec)) return spec;
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!match) throw new Error(`current version is not semver: ${current}`);
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (spec === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (spec === 'minor') return `${major}.${minor + 1}.0`;
  if (spec === 'major') return `${major + 1}.0.0`;
  throw new Error(`invalid version spec: ${spec}`);
}

function updateFile(file, next, updated) {
  if (!fs.existsSync(file)) return;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  let changed = false;
  if (typeof data.version === 'string') {
    data.version = next;
    changed = true;
  }
  if (Array.isArray(data.plugins)) {
    for (const plugin of data.plugins) {
      if (plugin && typeof plugin === 'object' && typeof plugin.version === 'string') {
        plugin.version = next;
        changed = true;
      }
    }
  }
  if (changed) {
    updated.push({ file, data });
  }
}

function parseArgs(argv) {
  const args = { help: false, dryRun: false, root: process.cwd(), spec: 'patch' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--root') {
      i += 1;
      if (i >= argv.length) throw new Error('--root requires a directory');
      args.root = argv[i];
    } else if (!arg.startsWith('--') && args.spec === 'patch') {
      args.spec = arg;
    } else {
      throw new Error(`unexpected argument: ${arg}`);
    }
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
  const root = path.resolve(args.root);
  const pkgPath = path.join(root, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    process.stderr.write(`package.json not found at ${root}\n`);
    return 2;
  }
  let current;
  let next;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    current = pkg.version;
    next = bumpVersion(current, args.spec);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  const files = [
    'package.json',
    '.claude-plugin/plugin.json',
    '.claude-plugin/marketplace.json',
    '.codex-plugin/plugin.json',
  ];
  const updated = [];
  for (const rel of files) {
    updateFile(path.join(root, rel), next, updated);
  }
  for (const item of updated) {
    if (!args.dryRun) {
      fs.writeFileSync(item.file, `${JSON.stringify(item.data, null, 2)}\n`);
    }
  }
  const summary = {
    from: current,
    to: next,
    bump: args.spec,
    dry_run: args.dryRun,
    files: updated.map((item) => path.relative(root, item.file).split(path.sep).join('/')),
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { bumpVersion };
