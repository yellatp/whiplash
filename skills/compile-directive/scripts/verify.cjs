#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateSchema, loadSchema: loadDirectiveSchema } = require('./lint-directive.cjs');

const HELP = `Usage: verify.cjs [--root <dir>] [--directive <file>] [--report <file>] [--baseline <file>] [--update-baseline]

Verify .forge-kit/report.json against git reality, schema, scope, budget,
authority, acceptance commands and credentials. Exit 0 = pass.
Checks the directive scope plus approved scope amendments from the mission
store; pending amendments fail. A passing run writes .forge-kit/baseline.json
(changed files and SHA-256 content ids). Writes verify-result.json beside the
directive. Options: --state <file>, --mission <id>, --update-baseline.`;

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\b(?:api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*["']?[A-Za-z0-9_\-./+]{8,}/i,
];

function run(cmd, cwd, shell = false) {
  const result = spawnSync(cmd, {
    cwd,
    shell,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  return {
    status: result.status === null ? 1 : result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

function normalizePath(value) {
  let result = String(value).replace(/\\/g, '/').trim();
  while (result.startsWith('./')) result = result.slice(2);
  return result.replace(/\/+$/, '');
}

function hasGlob(pattern) {
  return /[*?[]/.test(pattern);
}

function globToRegExp(pattern) {
  let out = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else if ('\\^$.|+()[]{}'.includes(ch)) out += `\\${ch}`;
    else out += ch;
  }
  return new RegExp(`${out}$`);
}

function matches(file, pattern) {
  const normalized = normalizePath(pattern);
  if (globToRegExp(normalized).test(file)) return true;
  if (!hasGlob(normalized) && file.startsWith(`${normalized}/`)) return true;
  return false;
}

function changedFiles(root) {
  const status = spawnSync('git', ['status', '--porcelain', '-uall'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (status.error || status.status !== 0) {
    return { files: new Set(), error: `git status failed: ${(status.stderr || '').trim()}` };
  }
  const files = new Set();
  for (const line of (status.stdout || '').split(/\r?\n/)) {
    if (line.length < 4) continue;
    let file = line.slice(3);
    if (file.includes(' -> ')) file = file.split(' -> ').pop();
    file = file.trim();
    if (file.startsWith('"') && file.endsWith('"')) file = file.slice(1, -1);
    file = normalizePath(file);
    if (!file || file === '.forge-kit' || file.startsWith('.forge-kit/')) continue;
    files.add(file);
  }
  return { files, error: null };
}

function contentIds(root, files) {
  const entries = {};
  for (const file of [...files].sort()) {
    const full = path.join(root, file);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        const data = fs.readFileSync(full);
        entries[file] = {
          exists: true,
          size: data.length,
          sha256: crypto.createHash('sha256').update(data).digest('hex'),
        };
      } else {
        entries[file] = { exists: true, size: stat.size, sha256: null };
      }
    } catch (_) {
      entries[file] = { exists: false, size: 0, sha256: null };
    }
  }
  return entries;
}

function sameContent(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.exists === b.exists && a.sha256 === b.sha256 && a.size === b.size;
}

function checkRegression(root, report, failures) {
  const regression = report.regression;
  if (!regression || typeof regression !== 'object') return;
  const testCmd = regression.test_cmd;
  const baseRef = regression.base_ref;
  if (typeof testCmd !== 'string' || typeof baseRef !== 'string') return;
  const rev = spawnSync('git', ['rev-parse', '--verify', `${baseRef}^{commit}`], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (rev.error || rev.status !== 0) {
    failures.push(`regression base_ref does not resolve: ${baseRef}`);
    return;
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-regression-'));
  const worktree = path.join(tempDir, 'wt');
  const add = spawnSync('git', ['worktree', 'add', '--detach', worktree, rev.stdout.trim()], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (add.error || add.status !== 0) {
    failures.push(`regression worktree failed: ${(add.stderr || '').trim() || 'unknown error'}`);
    fs.rmSync(tempDir, { recursive: true, force: true });
    return;
  }
  try {
    if (typeof regression.test_path === 'string' && regression.test_path) {
      const src = path.join(root, regression.test_path);
      const dest = path.join(worktree, regression.test_path);
      if (fs.existsSync(src)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.cpSync(src, dest, { recursive: true });
      } else {
        failures.push(`regression test_path not found: ${regression.test_path}`);
      }
    }
    const before = spawnSync(testCmd, {
      cwd: worktree,
      shell: true,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (before.status === 0) {
      failures.push(
        `regression test did not fail before the fix (${baseRef}): ${testCmd}`
      );
    }
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', worktree], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    });
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
  const after = spawnSync(testCmd, {
    cwd: root,
    shell: true,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (after.status !== 0) {
    failures.push(`regression test failed after the fix: ${testCmd}`);
  }
}

function loadSchema() {
  const schemaPath = path.resolve(__dirname, '..', 'schemas', 'report.schema.json');
  return JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
}

function loadStateFile(options) {
  const file =
    options.state ||
    process.env.FORGE_KIT_STATE_FILE ||
    path.join(os.homedir(), '.forge-kit', 'state.json');
  if (!fs.existsSync(file)) return { missions: [] };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !Array.isArray(data.missions)) return { missions: [] };
    return data;
  } catch (_) {
    return { missions: [] };
  }
}

function findMissionForVerify(state, options, root, directivePath) {
  const relative = path.relative(root, path.resolve(directivePath)).split(path.sep).join('/');
  const dirBase = path.basename(path.dirname(path.resolve(directivePath)));
  if (options.mission) {
    return state.missions.find((mission) => mission.id === options.mission) || null;
  }
  return (
    state.missions.find((mission) => normalizePath(mission.directive_path || '') === relative) ||
    state.missions.find((mission) => mission.id === dirBase && relative.startsWith('.forge-kit/missions/')) ||
    null
  );
}

function verify(options) {
  const root = path.resolve(options.root || process.cwd());
  const directivePath =
    options.directive || path.join(root, '.forge-kit', 'directive.json');
  const reportPath = options.report || path.join(root, '.forge-kit', 'report.json');
  const baselinePath =
    options.baseline || path.join(root, '.forge-kit', 'baseline.json');
  const failures = [];
  const acceptance = [];

  let directive;
  let report;
  let schema;
  try {
    directive = JSON.parse(fs.readFileSync(directivePath, 'utf8'));
  } catch (error) {
    return { pass: false, failures: [`cannot read directive: ${error.message}`] };
  }
  try {
    report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  } catch (error) {
    return { pass: false, failures: [`cannot read report: ${error.message}`] };
  }
  try {
    schema = loadSchema();
  } catch (error) {
    return { pass: false, failures: [`cannot read report schema: ${error.message}`] };
  }
  try {
    const directiveSchema = loadDirectiveSchema(directive.schema_version);
    for (const error of validateSchema(directiveSchema, directive)) {
      failures.push(`directive schema: ${error}`);
    }
  } catch (error) {
    failures.push(`directive schema: ${error.message}`);
  }

  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return { pass: false, failures: ['report must be a JSON object'] };
  }
  for (const error of validateSchema(schema, report)) {
    failures.push(`report schema: ${error}`);
  }

  const keys = Object.keys(report);
  if (keys[0] !== 'schema_version') {
    failures.push('report schema_version must be the first field');
  }
  if (report.schema_version !== 1) {
    failures.push('report schema_version must be 1');
  }
  if (report.status !== 'done') {
    failures.push(`report status is not done: ${JSON.stringify(report.status)}`);
  }
  if (report.directive_id !== directive.directive_id) {
    failures.push(
      `report directive_id ${JSON.stringify(report.directive_id)} does not match directive ${JSON.stringify(directive.directive_id)}`
    );
  }

  const changed = changedFiles(root);
  if (changed.error) failures.push(changed.error);
  const actual = changed.files;

  const claimed = new Set(
    (Array.isArray(report.files_modified) ? report.files_modified : [])
      .filter((item) => typeof item === 'string')
      .map(normalizePath)
  );
  const onlyClaimed = [...claimed].filter((item) => !actual.has(item)).sort();
  const onlyActual = [...actual].filter((item) => !claimed.has(item)).sort();
  if (onlyClaimed.length > 0 || onlyActual.length > 0) {
    failures.push(
      `claimed vs actual mismatch: only-claimed=${JSON.stringify(onlyClaimed)}, only-actual=${JSON.stringify(onlyActual)}`
    );
  }

  const state = loadStateFile(options);
  const mission = findMissionForVerify(state, options, root, directivePath);
  if (options.mission && !mission) failures.push(`mission not found: ${options.mission}`);
  const originalScopeOut = Array.isArray(directive.scope_out) ? directive.scope_out.slice() : [];
  const effectiveIn = Array.isArray(directive.scope_in) ? directive.scope_in.slice() : [];
  let effectiveOut = originalScopeOut.slice();
  const approvedAmendments = [];
  if (mission) {
    for (const amendment of mission.scope_amendments || []) {
      if (amendment.status === 'pending') {
        failures.push(`BLOCKED: PENDING SCOPE AMENDMENT ${amendment.id}. Approve or reject it.`);
      } else if (amendment.status === 'approved') {
        approvedAmendments.push(amendment);
        for (const pattern of amendment.add_in || []) effectiveIn.push(pattern);
        for (const pattern of amendment.remove_out || []) {
          effectiveOut = effectiveOut.filter((entry) => entry !== pattern);
        }
      }
    }
  }
  for (const file of [...actual].sort()) {
    const inside = effectiveIn.some((pattern) => matches(file, pattern));
    const forbidden = effectiveOut.some((pattern) => matches(file, pattern));
    if (!inside || forbidden) {
      failures.push(`BLOCKED: OUT OF SCOPE ${file}. Propose a scope amendment or drop the change.`);
    }
  }
  const removedPatterns = new Set();
  for (const amendment of approvedAmendments) {
    for (const pattern of amendment.remove_out || []) {
      if (originalScopeOut.includes(pattern)) removedPatterns.add(pattern);
    }
  }
  const usedAmendments = approvedAmendments
    .filter((amendment) => {
      const adds = amendment.add_in || [];
      const removes = (amendment.remove_out || []).filter((pattern) => removedPatterns.has(pattern));
      return [...actual].some(
        (file) =>
          adds.some((pattern) => matches(file, pattern)) ||
          removes.some((pattern) => matches(file, pattern))
      );
    })
    .map((amendment) => amendment.id);

  const maxFiles = directive.budget && directive.budget.max_files_changed;
  if (Number.isInteger(maxFiles) && actual.size > maxFiles) {
    failures.push(`budget exceeded: ${actual.size} files changed, max ${maxFiles}`);
  }

  const authority = directive.authority;
  const role = directive.role;
  if (authority === 'read_only' && actual.size > 0) {
    failures.push('read-only role modified files');
  } else if (authority === 'test_only' && role !== 'qa' && actual.size > 0) {
    failures.push('read-only role modified files');
  }

  for (const cmd of Array.isArray(directive.acceptance_commands)
    ? directive.acceptance_commands
    : []) {
    const result = run(cmd, root, true);
    acceptance.push({ cmd, exit: result.status });
    if (result.status !== 0) {
      failures.push(`acceptance command failed: ${cmd} (exit ${result.status})`);
    }
  }

  checkRegression(root, report, failures);

  let scanText = '';
  const diff = spawnSync('git', ['diff', 'HEAD', '--'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (!diff.error && diff.status === 0) scanText += diff.stdout || '';
  for (const file of [...actual].sort()) {
    const full = path.join(root, file);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile() && stat.size <= 200000) {
        scanText += `\n${fs.readFileSync(full, 'utf8')}`;
      }
    } catch (_) {
      // Deleted files have no content to scan.
    }
  }
  if (SECRET_PATTERNS.some((pattern) => pattern.test(scanText))) {
    failures.push('possible literal credential in diff or changed files');
  }

  const currentIds = contentIds(root, actual);
  let baselineStatus = 'not-written';
  let baselineData = null;
  if (fs.existsSync(baselinePath)) {
    try {
      baselineData = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    } catch (error) {
      failures.push(`cannot read baseline: ${error.message}`);
    }
  }
  if (
    baselineData &&
    baselineData.directive_id === directive.directive_id &&
    !options.updateBaseline
  ) {
    const oldFiles = baselineData.files || {};
    const drift = [];
    for (const file of new Set([...Object.keys(oldFiles), ...Object.keys(currentIds)])) {
      if (!sameContent(oldFiles[file], currentIds[file])) drift.push(file);
    }
    if (drift.length > 0) {
      failures.push(`baseline drift: ${drift.sort().join(', ')}`);
    }
  }

  if (failures.length === 0) {
    const shouldWrite =
      options.updateBaseline ||
      !baselineData ||
      baselineData.directive_id !== directive.directive_id;
    if (shouldWrite) {
      fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
      const payload = {
        schema_version: 1,
        directive_id: directive.directive_id,
        written_at: new Date().toISOString(),
        files: currentIds,
      };
      fs.writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`);
      baselineStatus = 'written';
    } else {
      baselineStatus = 'matched';
    }
  }

  const result = {
    pass: failures.length === 0,
    failures,
    changed_files: [...actual].sort(),
    acceptance,
    baseline: { path: baselinePath, status: baselineStatus },
    used_amendments: usedAmendments,
    effective_scope: { in: effectiveIn, out: effectiveOut },
  };
  const verifyResultPath = path.join(path.dirname(path.resolve(directivePath)), 'verify-result.json');
  try {
    fs.mkdirSync(path.dirname(verifyResultPath), { recursive: true });
    fs.writeFileSync(
      verifyResultPath,
      `${JSON.stringify(
        {
          schema_version: 1,
          directive_id: directive.directive_id,
          mission_id: mission ? mission.id : null,
          pass: result.pass,
          failures,
          checked_at: new Date().toISOString(),
        },
        null,
        2
      )}\n`
    );
    result.verify_result = {
      path: path.relative(root, verifyResultPath).split(path.sep).join('/'),
      pass: result.pass,
    };
  } catch (error) {
    result.failures.push(`cannot write verify result: ${error.message}`);
    result.pass = false;
  }
  return result;
}

function parseArgs(argv) {
  const args = { updateBaseline: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--root') args.root = argv[++i];
    else if (arg === '--directive') args.directive = argv[++i];
    else if (arg === '--report') args.report = argv[++i];
    else if (arg === '--baseline') args.baseline = argv[++i];
    else if (arg === '--state') args.state = argv[++i];
    else if (arg === '--mission') args.mission = argv[++i];
    else if (arg === '--update-baseline') args.updateBaseline = true;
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
  const result = verify(args);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.pass ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { verify, matches, normalizePath };
