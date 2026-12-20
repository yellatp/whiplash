#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HELP = `Usage: state.cjs <command> [options]

Mission store (JSON, zero dependencies, atomic writes, lock file).
Commands:
  new --project-id <id> --raw-intent <text> [--role r] [--complexity c]
      [--scope-in <glob>]... [--scope-out <glob>]... [--max-files-changed n]
      [--max-retries n] [--parent-id id] [--root dir]
  show <id>
  list [--project-id id] [--status status] [--root dir]
  set-status <id> <status> [--reason text] [--verify-result path] [--root dir]
  resume [--project-id id] [--root dir]
  propose-scope --mission <id> --add-in <glob> --remove-out <glob> --reason <text> [--root dir]
  approve-scope --mission <id> --amendment <id> --confirmed-by-human [--root dir]
  reject-scope --mission <id> --amendment <id> [--reason text] [--root dir]

Statuses: compiled, approved, running, verified, failed, blocked.
Legal transitions: compiled -> approved|blocked; approved -> running|blocked;
running -> verified|failed|blocked; failed -> running (retries remaining)|blocked;
blocked -> compiled; verified -> none.
State file: ~/.forge-kit/state.json (override with FORGE_KIT_STATE_FILE).
Directives and reports stay under <repo>/.forge-kit/missions/<id>/; the store keeps paths, status, scope and history.`;

const STATUSES = ['compiled', 'approved', 'running', 'verified', 'failed', 'blocked'];
const ROLES = ['investigator', 'builder', 'qa'];
const COMPLEXITIES = ['fast', 'standard', 'full'];
const TRANSITIONS = {
  compiled: ['approved', 'blocked'],
  approved: ['running', 'blocked'],
  running: ['verified', 'failed', 'blocked'],
  failed: ['running', 'blocked'],
  blocked: ['compiled'],
  verified: [],
};
const BOOLEAN_FLAGS = new Set(['confirmedByHuman']);
const ARRAY_FLAGS = new Set(['scopeIn', 'scopeOut', 'addIn', 'removeOut']);

function statePath() {
  if (process.env.FORGE_KIT_STATE_FILE) return path.resolve(process.env.FORGE_KIT_STATE_FILE);
  return path.join(os.homedir(), '.forge-kit', 'state.json');
}

function lockPath() {
  return `${statePath()}.lock`;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function withLock(fn) {
  const file = lockPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const timeout = Number(process.env.FORGE_KIT_LOCK_TIMEOUT_MS || 2000);
  const started = Date.now();
  let handle = null;
  while (handle === null) {
    try {
      handle = fs.openSync(file, 'wx');
      fs.writeSync(handle, `${process.pid}\n`);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() - started >= timeout) {
        throw new Error(`state is locked by another process: ${file}`);
      }
      sleep(25);
    }
  }
  try {
    return fn();
  } finally {
    try {
      fs.closeSync(handle);
    } catch (_) {
      // ignore close errors
    }
    try {
      fs.unlinkSync(file);
    } catch (_) {
      // ignore unlock errors
    }
  }
}

function normalizeMission(mission) {
  if (!mission || typeof mission !== 'object') return mission;
  if (!Array.isArray(mission.scope_in)) mission.scope_in = [];
  if (!Array.isArray(mission.scope_out)) mission.scope_out = [];
  if (!mission.budget || typeof mission.budget !== 'object') {
    mission.budget = { max_files_changed: 1, max_retries: 1 };
  }
  if (!Array.isArray(mission.scope_amendments)) mission.scope_amendments = [];
  if (!Array.isArray(mission.history)) mission.history = [];
  if (!Number.isInteger(mission.retries)) mission.retries = 0;
  return mission;
}

function loadState() {
  const file = statePath();
  if (!fs.existsSync(file)) return { schema_version: 1, missions: [] };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`corrupt state file: ${error.message}`);
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.missions)) {
    throw new Error('corrupt state file: missions array is missing');
  }
  data.missions = data.missions.map(normalizeMission);
  return data;
}

function saveState(state) {
  const file = statePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  try {
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch (_) {
      // ignore cleanup errors
    }
    throw error;
  }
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
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    if (BOOLEAN_FLAGS.has(key)) {
      options[key] = true;
      continue;
    }
    if (ARRAY_FLAGS.has(key)) {
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} requires a value`);
      if (!options[key]) options[key] = [];
      options[key].push(argv[i]);
      continue;
    }
    i += 1;
    if (i >= argv.length) throw new Error(`${arg} requires a value`);
    options[key] = argv[i];
  }
  return { positional, options };
}

function nextTransitions(mission) {
  const from = mission.status;
  const allowed = (TRANSITIONS[from] || []).slice();
  if (from === 'failed') {
    const max = (mission.budget && mission.budget.max_retries) || 0;
    if ((mission.retries || 0) >= max) return allowed.filter((to) => to !== 'running');
  }
  return allowed;
}

function findMission(state, id) {
  return state.missions.find((item) => item.id === id) || null;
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
  const maxFiles = options.maxFilesChanged === undefined ? 1 : Number(options.maxFilesChanged);
  const maxRetries = options.maxRetries === undefined ? 1 : Number(options.maxRetries);
  if (!Number.isInteger(maxFiles) || maxFiles < 0) {
    process.stderr.write('--max-files-changed must be a non-negative integer\n');
    return 2;
  }
  if (!Number.isInteger(maxRetries) || maxRetries < 0) {
    process.stderr.write('--max-retries must be a non-negative integer\n');
    return 2;
  }
  const root = path.resolve(options.root || process.cwd());
  if (!fs.existsSync(root)) {
    process.stderr.write(`root does not exist: ${root}\n`);
    return 2;
  }
  return withLock(() => {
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
      scope_in: options.scopeIn || [],
      scope_out: options.scopeOut || [],
      budget: { max_files_changed: maxFiles, max_retries: maxRetries },
      scope_amendments: [],
      history: [],
      created_at: timestamp,
      updated_at: timestamp,
    };
    state.missions.push(mission);
    saveState(state);
    process.stdout.write(`${JSON.stringify(mission, null, 2)}\n`);
    return 0;
  });
}

function cmdShow(argv) {
  const { positional } = parseOptions(argv);
  if (positional.length !== 1) {
    process.stderr.write('usage: state.cjs show <id>\n');
    return 2;
  }
  const state = loadState();
  const mission = findMission(state, positional[0]);
  if (!mission) {
    process.stderr.write(`mission not found: ${positional[0]}\n`);
    return 1;
  }
  process.stdout.write(`${JSON.stringify(mission, null, 2)}\n`);
  return 0;
}

function cmdList(argv) {
  const { options } = parseOptions(argv);
  const state = loadState();
  let rows = state.missions.slice();
  if (options.projectId) rows = rows.filter((mission) => mission.project_id === options.projectId);
  if (options.status) rows = rows.filter((mission) => mission.status === options.status);
  process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
  return 0;
}

function locateVerifyResult(root, mission, explicit) {
  const candidates = [];
  if (explicit) candidates.push(path.resolve(explicit));
  if (mission.directive_path) {
    candidates.push(path.join(root, path.dirname(mission.directive_path), 'verify-result.json'));
  }
  candidates.push(path.join(root, '.forge-kit', 'verify-result.json'));
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function cmdSetStatus(argv) {
  const { positional, options } = parseOptions(argv);
  if (positional.length !== 2) {
    process.stderr.write('usage: state.cjs set-status <id> <status> [--reason text] [--verify-result path]\n');
    return 2;
  }
  const [id, to] = positional;
  if (!STATUSES.includes(to)) {
    process.stderr.write(`invalid status: ${to} (expected ${STATUSES.join(', ')})\n`);
    return 2;
  }
  const root = path.resolve(options.root || process.cwd());
  return withLock(() => {
    const state = loadState();
    const mission = findMission(state, id);
    if (!mission) {
      process.stderr.write(`mission not found: ${id}\n`);
      return 1;
    }
    const from = mission.status;
    const legal = (TRANSITIONS[from] || []).includes(to);
    const retryBlocked =
      from === 'failed' &&
      to === 'running' &&
      (mission.retries || 0) >= ((mission.budget && mission.budget.max_retries) || 0);
    if (!legal || retryBlocked) {
      process.stderr.write(`REJECTED: illegal transition ${from} -> ${to}.\n`);
      return 1;
    }
    let verifyResultPath = null;
    if (to === 'verified') {
      const file = locateVerifyResult(root, mission, options.verifyResult);
      let result = null;
      if (file) {
        try {
          result = JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch (_) {
          result = null;
        }
      }
      if (!file || !result || result.pass !== true || (result.mission_id && result.mission_id !== id)) {
        process.stderr.write('BLOCKED: MISSING verify_result. Supply verify_result and re-run.\n');
        return 1;
      }
      verifyResultPath = path.relative(root, file).split(path.sep).join('/');
    }
    const at = nowIso();
    if (from === 'failed' && to === 'running') mission.retries = (mission.retries || 0) + 1;
    const defaultReason =
      to === 'blocked' ? 'blocked' : from === 'failed' && to === 'running' ? 'retry' : `moved to ${to}`;
    mission.status = to;
    mission.updated_at = at;
    mission.history.push({ from, to, at, reason: options.reason || defaultReason });
    if (verifyResultPath) mission.verify_result_path = verifyResultPath;
    saveState(state);
    process.stdout.write(`${JSON.stringify(mission, null, 2)}\n`);
    return 0;
  });
}

function cmdResume(argv) {
  const { options } = parseOptions(argv);
  const root = path.resolve(options.root || process.cwd());
  const projectId = options.projectId || currentProjectId(root);
  const state = loadState();
  const rows = state.missions
    .filter((mission) => mission.project_id === projectId && mission.status !== 'verified')
    .map((mission) => ({ ...mission, next_transitions: nextTransitions(mission) }));
  process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
  return 0;
}

function cmdProposeScope(argv) {
  const { options } = parseOptions(argv);
  if (!options.mission || !options.reason || (!options.addIn && !options.removeOut)) {
    process.stderr.write('usage: state.cjs propose-scope --mission <id> --add-in <glob> --remove-out <glob> --reason <text>\n');
    return 2;
  }
  const root = path.resolve(options.root || process.cwd());
  return withLock(() => {
    const state = loadState();
    const mission = findMission(state, options.mission);
    if (!mission) {
      process.stderr.write(`mission not found: ${options.mission}\n`);
      return 1;
    }
    const number = mission.scope_amendments.length + 1;
    const amendment = {
      id: `am-${number}`,
      status: 'pending',
      add_in: options.addIn || [],
      remove_out: options.removeOut || [],
      reason: options.reason,
      proposed_at: nowIso(),
      decided_at: null,
      confirmed_by_human: false,
    };
    mission.scope_amendments.push(amendment);
    mission.updated_at = nowIso();
    saveState(state);
    process.stdout.write(`${JSON.stringify({ mission_id: mission.id, ...amendment }, null, 2)}\n`);
    return 0;
  });
}

function decideAmendment(argv, decision) {
  const { options } = parseOptions(argv);
  if (!options.mission || !options.amendment) {
    process.stderr.write(`usage: state.cjs ${decision === 'approved' ? 'approve-scope' : 'reject-scope'} --mission <id> --amendment <id>${decision === 'approved' ? ' --confirmed-by-human' : ''}\n`);
    return 2;
  }
  if (decision === 'approved' && options.confirmedByHuman !== true) {
    process.stderr.write('--confirmed-by-human is required to approve a scope amendment\n');
    return 2;
  }
  return withLock(() => {
    const state = loadState();
    const mission = findMission(state, options.mission);
    if (!mission) {
      process.stderr.write(`mission not found: ${options.mission}\n`);
      return 1;
    }
    const amendment = mission.scope_amendments.find((item) => item.id === options.amendment);
    if (!amendment) {
      process.stderr.write(`amendment not found: ${options.amendment}\n`);
      return 1;
    }
    if (amendment.status !== 'pending') {
      process.stderr.write(`REJECTED: illegal transition ${amendment.status} -> ${decision}.\n`);
      return 1;
    }
    amendment.status = decision;
    amendment.decided_at = nowIso();
    amendment.confirmed_by_human = decision === 'approved';
    if (decision === 'rejected' && options.reason) amendment.reason = options.reason;
    mission.updated_at = nowIso();
    saveState(state);
    process.stdout.write(`${JSON.stringify({ mission_id: mission.id, ...amendment }, null, 2)}\n`);
    return 0;
  });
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
    if (command === 'show') return cmdShow(rest);
    if (command === 'list') return cmdList(rest);
    if (command === 'set-status') return cmdSetStatus(rest);
    if (command === 'resume') return cmdResume(rest);
    if (command === 'propose-scope') return cmdProposeScope(rest);
    if (command === 'approve-scope') return decideAmendment(rest, 'approved');
    if (command === 'reject-scope') return decideAmendment(rest, 'rejected');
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

module.exports = { HELP, TRANSITIONS, nextTransitions };
