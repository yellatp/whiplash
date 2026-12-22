'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadEnv, applyEnv } = require('../lib/loadenv.cjs');

test('loadEnv parses KEY=VALUE, comments, quotes and blanks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(
    file,
    [
      '# comment',
      'FOO=bar',
      'QUOTED="hello world"',
      'SINGLE=\'a b\'',
      '',
      'TRAILING_SPACE=value  ',
    ].join('\n')
  );
  const vars = loadEnv(file);
  assert.equal(vars.FOO, 'bar');
  assert.equal(vars.QUOTED, 'hello world');
  assert.equal(vars.SINGLE, 'a b');
  assert.equal(vars.TRAILING_SPACE, 'value');
});

test('loadEnv returns empty for a missing file', () => {
  assert.deepEqual(loadEnv(path.join(os.tmpdir(), 'does-not-exist-.env')), {});
});

test('applyEnv does not overwrite existing environment variables', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, 'BENCH_OPENAI_MODEL=from-file\nBENCH_NEW_VAR=new\n');

  const previous = process.env.BENCH_OPENAI_MODEL;
  process.env.BENCH_OPENAI_MODEL = 'from-process';
  delete process.env.BENCH_NEW_VAR;
  try {
    const vars = applyEnv(file);
    assert.equal(vars.BENCH_OPENAI_MODEL, 'from-file');
    assert.equal(process.env.BENCH_OPENAI_MODEL, 'from-process'); // not overwritten
    assert.equal(process.env.BENCH_NEW_VAR, 'new'); // newly set
  } finally {
    delete process.env.BENCH_NEW_VAR;
    if (previous === undefined) delete process.env.BENCH_OPENAI_MODEL;
    else process.env.BENCH_OPENAI_MODEL = previous;
  }
});

test('applyEnv respects an explicitly-set empty string (does not backfill it)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, 'BENCH_DEEPSEEK_API_KEY=sk-from-file\n');

  const previous = process.env.BENCH_DEEPSEEK_API_KEY;
  process.env.BENCH_DEEPSEEK_API_KEY = '';
  try {
    applyEnv(file);
    assert.equal(process.env.BENCH_DEEPSEEK_API_KEY, ''); // explicit empty wins
  } finally {
    if (previous === undefined) delete process.env.BENCH_DEEPSEEK_API_KEY;
    else process.env.BENCH_DEEPSEEK_API_KEY = previous;
  }
});
