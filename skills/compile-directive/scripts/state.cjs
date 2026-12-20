#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HELP = `Usage: state.cjs <command> [options]

Minimal mission store (JSON, zero dependencies). Commands:
  new --project-id <id> --raw-intent <text> [--role r] [--complexity c] [--parent-id id] [--root dir]
  set-status <id> <compiled|approved|running|verified|failed|blocked>
  resume [--project-id id] [--root dir]

State file: ~/.forge-kit/state.json (override with FORGE_KIT_STATE_FILE).
Directives and reports stay under <repo>/.forge-kit/missions/<id>/; the store
keeps paths and status only.`;

const STATUSES = ['compiled', 'approved', 'running', 'verified', 'failed', 'blocked'];
const UNFINISHED = ['compiled', 'approved', 'running'];
const ROLES = ['investigator', 'builder', 'qa'];
const COMPLEXITIES = ['fast', 'standard', 'full'];

function statePath() {
  if (process.env.FORGE_KIT_STATE_FILE) return path.resolve(process.env.FORGE_KIT_STATE_FILE);
  return path.join(os.homedir(), '.forge-kit', 'state.json');
}

function loadState() {
  const file = statePath();
  if (!fs.existsSync(file)) return { schema_version: 1, missions: [] };
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data || typeof data !== 'object' || !Array.isArray(data.missions)) {
    throw new Error('state file is malformed');
  }
  return data;
}

function saveState(state) {
  const file = statePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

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

function ensureGitignore(root) {
  const file = path.join(root, '.gitignore');
  let lines = [];
  if (fs.existsSync(file)) lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  if (lines.some((line) => line.trim() === '.forge-kit/')) return;
  const content = lines.join('\n').trimEnd();
  fs.writeFileSync(file, `${content ? `${content}\n` : ''}.forge-kit/\n`);
}

function currentProjectId(root) {
  const full = path.resolve(root);
  const commit = sh(['git', 'rev-list', '--max-parents=0', 'HEAD'], full);
  if (commit) return commit.split(/\r?\n/)[0];
  const remote = sh(['git', 'remote', 'get-url', 'origin'], full);
  return remote || full;
}

function newMissionId(state) {
  for (;;) {
    const stamp = new Date()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, '')
      .replace('T', '-');
    const candidate = `${stamp}-${crypto.randomBytes(3).toString('hex')}`;
    if (!state.missions.some((mission) => mission.id === candidate)) return candidate;
  }
}

function parseOptions(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} requires a value`);
      options[key] = argv[i];
    } else {
      positional.push(arg);
    }
  }
  return { positional, options };
}

function cmdNew(argv) {
  const { options } = parseOptions(argv);
  for (const key of ['projectId', 'rawIntent']) {
    if (!options[key]) {
      process.stderr.write(`--${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)} is required\n`);
      return 2;
    }
  }
  if (options.role && !ROLES.includes(options.role)) {
    process.stderr.write(`invalid role: ${options.role}\n`);
    return 2;
  }
  if (options.complexity && !COMPLEXITIES.includes(options.complexity)) {
    process.stderr.write(`invalid complexity: ${options.complexity}\n`);
    return 2;
  }
  const root = path.resolve(options.root || process.cwd());
  if (!fs.existsSync(root)) {
    process.stderr.write(`root does not exist: ${root}\n`);
    return 2;
  }
  const state = loadState();
  const id = newMissionId(state);
  const relDir = path.posix.join('.forge-kit', 'missions', id);
  fs.mkdirSync(path.join(root, relDir), { recursive: true });
  ensureGitignore(root);
  const timestamp = nowIso();
  const mission = {
    id,
    project_id: options.projectId,
    raw_intent: options.rawIntent,
    role: options.role || null,
    complexity: options.complexity || null,
    status: 'compiled',
    directive_path: `${relDir}/directive.json`,
    report_path: `${relDir}/report.json`,
    retries: 0,
    parent_id: options.parentId || null,
    created_at: timestamp,
    updated_at: timestamp,
  };
  state.missions.push(mission);
  saveState(state);
  process.stdout.write(`${JSON.stringify(mission, null, 2)}\n`);
  return 0;
}

function cmdSetStatus(argv) {
  const { positional } = parseOptions(argv);
  if (positional.length !== 2) {
    process.stderr.write('usage: state.cjs set-status <id> <status>\n');
    return 2;
  }
  const [id, status] = positional;
  if (!STATUSES.includes(status)) {
    process.stderr.write(`invalid status: ${status} (expected ${STATUSES.join(', ')})\n`);
    return 2;
  }
  const state = loadState();
  const mission = state.missions.find((item) => item.id === id);
  if (!mission) {
    process.stderr.write(`mission not found: ${id}\n`);
    return 1;
  }
  mission.status = status;
  mission.updated_at = nowIso();
  saveState(state);
  process.stdout.write(`${JSON.stringify(mission, null, 2)}\n`);
  return 0;
}

function cmdResume(argv) {
  const { options } = parseOptions(argv);
  const root = path.resolve(options.root || process.cwd());
  const projectId = options.projectId || currentProjectId(root);
  const state = loadState();
  const rows = state.missions.filter(
    (mission) =>
      mission.project_id === projectId && UNFINISHED.includes(mission.status)
  );
  process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
  return 0;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    process.stdout.write(`${HELP}\n`);
    return argv.length === 0 ? 2 : 0;
  }
  const command = argv[0];
  const rest = argv.slice(1);
  if (rest.includes('--help') || rest.includes('-h')) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  try {
    if (command === 'new') return cmdNew(rest);
    if (command === 'set-status') return cmdSetStatus(rest);
    if (command === 'resume') return cmdResume(rest);
    process.stderr.write(`unknown command: ${command}\n`);
    return 2;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { HELP };
