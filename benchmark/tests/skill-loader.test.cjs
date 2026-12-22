'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadSkillPrompt, skillDir } = require('../lib/skill-loader.cjs');
const fs = require('node:fs');
const path = require('node:path');

test('loads a real skill prompt with overview, process and hard rules', () => {
  const prompt = loadSkillPrompt('diagnose-bug');
  assert.ok(prompt, 'diagnose-bug prompt should load');
  assert.ok(prompt.length > 200, 'should contain real content');
  assert.match(prompt, /process/i);
});

test('loads each skill mapped in tasks.jsonl', () => {
  const tasks = fs
    .readFileSync(path.join(__dirname, '..', 'tasks.jsonl'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  for (const task of tasks) {
    assert.ok(task.skill, `${task.id} should name a skill`);
    const prompt = loadSkillPrompt(task.skill);
    assert.ok(prompt, `${task.id} skill ${task.skill} should load from ${skillDir(task.skill)}`);
  }
});

test('returns null for a missing skill', () => {
  assert.equal(loadSkillPrompt('does-not-exist'), null);
});

test('skill prompt is bounded to a cap', () => {
  const prompt = loadSkillPrompt('compile-directive', 300);
  assert.ok(prompt.length <= 300);
});
