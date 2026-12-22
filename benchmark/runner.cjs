#!/usr/bin/env node
'use strict';

// Benchmark v2 runner. Executes one trial of one task under one arm (A/B/C)
// with an optional skills flag, in an isolated git work copy, with a bounded
// follow-up loop.
//
// Arms (A/B/C prompt-length ablation):
//   A  raw/vague prompt, no rewrite
//   B  compact Whiplash directive
//   C  expanded Whiplash directive (extra explanatory context)
// Skills is an orthogonal flag: when set, the matching operational skill is
// loaded and its token cost tracked as local (non-billed) tokens.
//
// Follow-up loop: after the first driver run, run acceptance + regression. If
// either fails and follow-ups remain, feed the concise test/error output back
// to the driver and re-run, up to --max-followups (default 2). First-try pass
// is recorded separately from final pass. Token buckets are summed across
// turns (reasoning is a subset of output, never double-counted).

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { applyEnv } = require('./lib/loadenv.cjs');

const HELP = `Usage: runner.cjs --task <id> --arm A|B|C --driver <command> [options]

Run one benchmark trial in an isolated working copy with a bounded follow-up
loop. See the header comment for arm and skills semantics.

Options:
  --task <id>            task id in tasks.jsonl (required)
  --arm A|B|C            benchmark arm (required)
  --skills               enable the operational skills flag (orthogonal)
  --driver <command>     shell command invoked in the work dir (required)
  --fixture <dir>        direct fixture repo path (overrides task repo_fixture)
  --fixtures <dir>       fixture repositories root (default benchmark/fixtures)
  --work <dir>           isolated work root (default benchmark/work)
  --tasks <file>         task list (default benchmark/tasks.jsonl)
  --trial <n>            trial number, positive integer (default 1)
  --max-followups <n>    follow-up correction turns allowed (default 2)
  --quality <0..1>       blind-reviewed code quality score (default derived)
  --out <file>           append run record here (default benchmark/results/runs.json)
  --json                 print the run record to stdout as JSON`;

function sh(cmd, cwd) {
  return spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', windowsHide: true });
}

function parseArgs(argv) {
  const args = { help: false, json: false, trial: 1, skills: false, maxFollowups: 2 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--skills') args.skills = true;
    else if (arg === '--task') args.task = argv[++i];
    else if (arg === '--arm') args.arm = argv[++i];
    else if (arg === '--driver') args.driver = argv[++i];
    else if (arg === '--fixture') args.fixture = argv[++i];
    else if (arg === '--fixtures') args.fixtures = argv[++i];
    else if (arg === '--work') args.work = argv[++i];
    else if (arg === '--tasks') args.tasks = argv[++i];
    else if (arg === '--trial') args.trial = Number(argv[++i]);
    else if (arg === '--max-followups') args.maxFollowups = Number(argv[++i]);
    else if (arg === '--quality') args.quality = Number(argv[++i]);
    else if (arg === '--out') args.out = argv[++i];
    else throw new Error(`unexpected argument: ${arg}`);
  }
  return args;
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else fs.copyFileSync(from, to);
  }
}

function compactPrompt(task) {
  return [
    `TASK: ${task.raw_prompt}`,
    '',
    '1. Inspect the relevant files.',
    '2. Implement the required change directly.',
    '3. Preserve the existing public API.',
    '4. Run the tests.',
  ].join('\n');
}

function expandedPrompt(task) {
  return [
    `TASK: ${task.raw_prompt}`,
    '',
    'Context: this is an existing repository. Infer conventions, limits, and',
    'response fields from the code before changing anything. Expected outcome:',
    task.expected_outcome || '',
    '',
    'Steps:',
    '1. Inspect the relevant files and existing conventions.',
    '2. Implement the required change directly and minimally.',
    '3. Preserve the existing public API and any behavior not named in the task.',
    '4. Run the acceptance and regression tests.',
    '',
    'Constraints: stay inside the task scope; do not refactor unrelated code;',
    'do not return recommendations instead of implementing the change.',
  ].join('\n');
}

function armPrompt(task, arm) {
  if (arm === 'A') return task.raw_prompt || task.description;
  if (arm === 'B') return compactPrompt(task);
  return expandedPrompt(task);
}

function readTurnMetrics(dir, turn) {
  const file = path.join(dir, `.bench-turn-${turn}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const metrics = JSON.parse(fs.readFileSync(file, 'utf8'));
    return metrics && metrics.token_measured ? metrics : null;
  } catch (_) {
    return null;
  }
}

function resolveTargetFiles(dir, task) {
  const patterns = task.target_scope || [];
  const files = [];
  const walk = (sub) => {
    for (const entry of fs.readdirSync(sub, { withFileTypes: true })) {
      const full = path.join(sub, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '.git') continue;
        walk(full);
      } else {
        files.push(path.relative(dir, full).split(path.sep).join('/'));
      }
    }
  };
  walk(dir);
  const matches = files.filter((file) =>
    patterns.some((pattern) => {
      const prefix = pattern.replace(/\*\*?.*$/, '').replace(/\/$/, '');
      return file.startsWith(prefix);
    })
  );
  return matches.join(',');
}

function gitDiffStats(dir) {
  const result = sh('git diff --numstat', dir);
  if (result.status !== 0) return { files: 0, added: 0, deleted: 0 };
  let files = 0;
  let added = 0;
  let deleted = 0;
  for (const line of (result.stdout || '').split(/\r?\n/)) {
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    files += 1;
    added += Number(parts[0]) || 0;
    deleted += Number(parts[1]) || 0;
  }
  return { files, added, deleted };
}

function concatFeedback(stdout, stderr, limit) {
  const text = `${(stderr || '').trim()}\n${(stdout || '').trim()}`.trim();
  if (!text) return '(no test output)';
  return text.split(/\r?\n/).slice(0, limit || 40).join('\n');
}

function main() {
  applyEnv();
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
  for (const required of ['task', 'arm', 'driver']) {
    if (!args[required]) {
      process.stderr.write(`--${required} is required\n`);
      return 2;
    }
  }
  if (!['A', 'B', 'C'].includes(args.arm)) {
    process.stderr.write('--arm must be A, B or C\n');
    return 2;
  }

  const root = path.resolve(__dirname);
  const tasksFile = path.resolve(args.tasks || path.join(root, 'tasks.jsonl'));
  const fixturesRoot = path.resolve(args.fixtures || path.join(root, 'fixtures'));
  const workRoot = path.resolve(args.work || path.join(root, 'work'));
  const outFile = path.resolve(args.out || path.join(root, 'results', 'runs.json'));

  const tasks = fs
    .readFileSync(tasksFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  const task = tasks.find((item) => item.id === args.task);
  if (!task) {
    process.stderr.write(`task not found: ${args.task}\n`);
    return 2;
  }

  const fixtureDir = args.fixture
    ? path.resolve(args.fixture)
    : path.join(fixturesRoot, task.repo_fixture);
  if (!fs.existsSync(fixtureDir)) {
    process.stderr.write(`fixture repo missing: ${fixtureDir}\n`);
    return 2;
  }

  const workDir = path.join(workRoot, `${args.task}-${args.arm}-${args.skills ? 's' : 'n'}-${args.trial}`);
  fs.rmSync(workDir, { recursive: true, force: true });
  copyTree(fixtureDir, workDir);

  sh('git init -q', workDir);
  sh('git add -A', workDir);
  sh('git -c user.email=benchmark@invalid -c user.name=benchmark commit -q -m baseline', workDir);

  const started = Date.now();
  const targetFiles = resolveTargetFiles(workDir, task);

  const driverMatch = /^(node\s+)(\.{1,2}[\/]|drivers[\/]|scripts[\/])(.+)$/.exec(args.driver);
  const driverCmd = driverMatch
    ? `${driverMatch[1]}${path.resolve(__dirname, driverMatch[2] + driverMatch[3])}`
    : args.driver;
  const driverArgv = driverCmd.match(/(?:[^\s"]+|"[^"]*")+/g) || [driverCmd];
  const driverBin = driverArgv[0];
  const driverArgs = driverArgv.slice(1).map((arg) => arg.replace(/^"|"$/g, ''));

  // Follow-up loop.
  const tokens = { input: 0, cached: 0, output: 0, reasoning: 0, local: 0 };
  let tokenMeasured = false;
  let firstTryPass = false;
  let finalPass = false;
  let followupsUsed = 0;
  let feedback = '';
  let costConfigured = false;
  let billedUsd = 0;

  for (let turn = 0; turn <= args.maxFollowups; turn += 1) {
    const metricsFile = path.join(workDir, `.bench-turn-${turn}.json`);
    const env = {
      ...process.env,
      BENCH_ARM: args.arm,
      BENCH_TASK: args.task,
      BENCH_TRIAL: String(args.trial),
      BENCH_METRICS_PATH: metricsFile,
      BENCH_TASK_FILES: targetFiles,
      BENCH_TURN: String(turn),
      BENCH_FEEDBACK: feedback,
      BENCH_SKILLS: args.skills ? '1' : '0',
      BENCH_SKILL_NAME: task.skill || '',
    };
    const prompt = turn === 0 ? armPrompt(task, args.arm) : armPrompt(task, args.arm);
    spawnSync(driverBin, driverArgs, {
      cwd: workDir,
      encoding: 'utf8',
      input: prompt,
      env,
      windowsHide: true,
    });

    const metrics = readTurnMetrics(workDir, turn);
    if (metrics) {
      tokenMeasured = true;
      tokens.input += metrics.input || 0;
      tokens.cached += metrics.cached || 0;
      tokens.output += metrics.output || 0;
      tokens.reasoning += metrics.reasoning || 0;
      tokens.local += metrics.local || 0;
      if (metrics.cost && metrics.cost.cost_configured) {
        costConfigured = true;
        billedUsd += Number(metrics.cost.billed_usd) || 0;
      }
    }

    const acceptance = sh(task.acceptance_command, workDir);
    const regression = sh(task.regression_command, workDir);
    const pass = acceptance.status === 0 && regression.status === 0;
    if (turn === 0) firstTryPass = pass;
    finalPass = pass;
    followupsUsed = turn; // number of follow-up turns actually used
    if (pass) break;
    feedback = concatFeedback(acceptance.stdout, acceptance.stderr + '\n' + regression.stderr);
  }

  const diff = gitDiffStats(workDir);
  const inScope = (file) =>
    (task.target_scope || []).some((pattern) => {
      const prefix = pattern.replace(/\*\*?.*$/, '').replace(/\/$/, '');
      return file.startsWith(prefix);
    });
  const changedFiles = (() => {
    const result = sh('git diff --name-only', workDir);
    if (result.status !== 0) return [];
    return (result.stdout || '').split(/\r?\n/).filter(Boolean);
  })();
  const outOfScope = changedFiles.filter((file) => !inScope(file)).length;

  const quality =
    args.quality !== undefined ? args.quality : finalPass ? 1 : 0.5;
  const scopeAdherence = changedFiles.length === 0 ? 1 : 1 - outOfScope / changedFiles.length;

  const record = {
    task_id: args.task,
    group: args.arm,
    skills: args.skills,
    trial: args.trial,
    tokens: { ...tokens, token_measured: tokenMeasured },
    cost: costConfigured
      ? { cost_configured: true, billed_usd: Math.round(billedUsd * 1e6) / 1e6, free: billedUsd === 0 }
      : { cost_configured: false, billed_usd: null, free: (tokens.input + tokens.output) === 0 },
    acceptance_passed: finalPass,
    regression_passed: finalPass,
    first_try_passed: firstTryPass,
    code_quality: quality,
    scope_adherence: scopeAdherence,
    correction_turns: followupsUsed,
    max_followups: args.maxFollowups,
    execution_time_ms: Date.now() - started,
    out_of_scope_files: outOfScope,
    pass_at_1: firstTryPass,
    lines_added: diff.added,
    lines_deleted: diff.deleted,
    files_changed: changedFiles.length,
    diff: { added: diff.added, deleted: diff.deleted, files: changedFiles.length },
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const runs = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')).runs || [] : [];
  runs.push(record);
  fs.writeFileSync(outFile, `${JSON.stringify({ schema_version: 2, runs }, null, 2)}\n`);

  if (args.json) process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { armPrompt, compactPrompt, expandedPrompt, copyTree };
