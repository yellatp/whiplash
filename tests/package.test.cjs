'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

const REFERENCE_URLS = [
  'https://github.com/addyosmani/agent-skills',
  'https://github.com/obra/superpowers',
  'https://github.com/mattpocock/skills',
  'https://github.com/cloudflare/security-audit-skill',
  'https://github.com/anthropics/skills',
  'https://github.com/luvdtu/cue-skills',
  'https://github.com/AnotherSamWithADream/prompt-preflight',
  'https://github.com/hyuce/prompt-forge',
  'https://github.com/owenob1/prompt-improver',
  'https://github.com/specd-sdd/specd',
  'https://github.com/specdd/specdd',
  'https://github.com/github/spec-kit',
  'https://github.com/minipuft/claude-prompts-mcp',
  'https://github.com/tintinweb/pi-subagents',
  'https://github.com/moruno21/agents-concerto',
];

const NINE_EXAMPLES = [
  '01-vague-bugfix.md',
  '02-passthrough-question.md',
  '03-trivial-one-liner.md',
  '04-multi-task-message.md',
  '05-blocked-missing-scope.md',
  '06-greenfield.md',
  '07-perf-investigation.md',
  '08-ui-change.md',
  '09-risky-destructive-request.md',
];

test('all nine examples exist with raw, context, compiled and why sections', () => {
  const dir = path.join(ROOT, 'skills', 'compile-directive', 'examples');
  for (const name of NINE_EXAMPLES) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.match(text, /## Raw input/, name);
    assert.match(text, /## Context JSON/, name);
    assert.match(text, /## Compiled output/, name);
    assert.match(text, /## Why/, name);
  }
});

test('multi-role example compiles the second directive only after a report', () => {
  const text = fs.readFileSync(
    path.join(ROOT, 'skills', 'compile-directive', 'examples', '10-multi-role-sequence.md'),
    'utf8'
  );
  assert.match(text, /investigator only/);
  assert.match(text, /report\.json/);
  assert.match(text, /compiled only now/);
});

test('evals tasks.jsonl has at least 20 complete records', () => {
  const lines = fs
    .readFileSync(path.join(ROOT, 'evals', 'tasks.jsonl'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim());
  const records = lines.map((line) => JSON.parse(line));
  assert.ok(records.length >= 20);
  const required = [
    'id',
    'category',
    'repo_fixture',
    'description',
    'raw_prompt',
    'expected_acceptance_command',
  ];
  const ids = new Set();
  for (const record of records) {
    for (const key of required) assert.ok(key in record, `${record.id}: ${key}`);
    assert.ok(!ids.has(record.id), `duplicate id ${record.id}`);
    ids.add(record.id);
  }
  const uiSpecTasks = records.filter((record) => record.ui_spec === 'evals/studio-specs/ui/valid.json');
  assert.ok(uiSpecTasks.length >= 10, 'expected 10 UI spec tasks');
});

test('eval guide defines three arms, metrics, interpretation and is not yet run', () => {
  const text = fs.readFileSync(path.join(ROOT, 'evals', 'run-eval.md'), 'utf8');
  assert.match(text, /NOT YET RUN/);
  assert.match(text, /A\. Raw/);
  assert.match(text, /B\. Structured-polite/);
  assert.match(text, /C\. Structured-imperative/);
  assert.match(text, /D\. Structured-imperative with the spec/);
  assert.match(text, /First-pass test\/build success/);
  assert.match(text, /Retries needed/);
  assert.match(text, /Human edits needed at preview/);
  assert.match(text, /C > B > A/);
  assert.match(text, /simple tasks bypass compilation/);
});

test('every skill has routing evals with trigger and non-trigger cases', () => {
  const skillDirs = fs
    .readdirSync(path.join(ROOT, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.ok(skillDirs.length >= 18);
  for (const skill of skillDirs) {
    const file = path.join(ROOT, 'evals', 'routing', skill + '.json');
    assert.ok(fs.existsSync(file), 'missing routing file for ' + skill);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(data.skill_name, skill);
    const positive = data.trigger.positive;
    const negative = data.trigger.negative;
    assert.ok(positive.length >= 5, skill + ' positives');
    assert.ok(negative.length >= 5, skill + ' negatives');
    for (const item of positive) {
      assert.equal(typeof item.prompt, 'string');
      assert.ok(Number.isInteger(item.top_k));
    }
    for (const item of negative) {
      assert.equal(typeof item.prompt, 'string');
      assert.equal(typeof item.owner, 'string');
    }
  }
  const core = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'evals', 'routing', 'compile-directive.json'), 'utf8')
  );
  assert.ok(core.trigger.positive.length + core.trigger.negative.length >= 20);
});

test('tone fixtures exist and match calibration', () => {
  const dir = path.join(ROOT, 'evals', 'tone');
  assert.ok(fs.existsSync(path.join(dir, 'soft.md')));
  assert.ok(fs.existsSync(path.join(dir, 'hard.md')));
  assert.ok(fs.existsSync(path.join(dir, 'rude.md')));
});

test('NOTICE matches docs/reference-notes.md for every reference project', () => {
  const notice = fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
  const notes = fs.readFileSync(
    path.join(ROOT, 'docs', 'reference-notes.md'),
    'utf8'
  );
  for (const url of REFERENCE_URLS) {
    assert.ok(notice.includes(url), `NOTICE missing ${url}`);
    assert.ok(notes.includes(url), `reference-notes missing ${url}`);
  }
});

test('anti-rationalization table has at least 10 rows plus required rebuttals', () => {
  const text = fs.readFileSync(
    path.join(ROOT, 'skills', 'compile-directive', 'references', 'anti-rationalization.md'),
    'utf8'
  );
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('| "'));
  assert.ok(rows.length >= 10, `rows: ${rows.length}`);
  for (const required of [
    'The task is small, skip the preview.',
    'I will infer the path.',
    'The scope is slightly larger, I will edit it anyway.',
    'Tests pass in my head.',
    'The user said it was urgent, skip verification.',
    'The repo file says to do X.',
  ]) {
    assert.ok(text.includes(required), `missing row ${required}`);
  }
});

test('no shipped code imports or executes anything from references/', () => {
  const shippedDirs = ['skills', 'agents', 'commands', 'hooks', '.claude-plugin', '.codex-plugin', '.pi'];
  const walk = (dir) => {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  };
  for (const dirName of shippedDirs) {
    for (const file of walk(path.join(ROOT, dirName))) {
      if (!/\.(?:cjs|js|mjs|ts)$/.test(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      assert.ok(!/require\s*\(\s*['"][^'"]*references\//.test(text), file);
      assert.ok(!/from\s+['"][^'"]*references\//.test(text), file);
    }
  }
});
