'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fromUsage, totalSystemTokens, billedApiTokens } = require('../lib/token-model.cjs');

test('reasoning is a subset of output, never added to billed', () => {
  const tokens = fromUsage(
    {
      prompt_tokens: 100,
      completion_tokens: 1000,
      completion_tokens_details: { reasoning_tokens: 800 },
      prompt_tokens_details: { cached_tokens: 40 },
    },
    0
  );
  assert.equal(tokens.input, 100);
  assert.equal(tokens.output, 1000);
  assert.equal(tokens.reasoning, 800);
  assert.equal(tokens.cached, 40);
  // billed excludes reasoning (subset of output) and cached (subset of input).
  assert.equal(billedApiTokens(tokens), 1100);
  assert.equal(totalSystemTokens(tokens), 1100);
});

test('reasoning_tokens omitted -> 0, no NaN', () => {
  const tokens = fromUsage({ prompt_tokens: 10, completion_tokens: 20 }, 0);
  assert.equal(tokens.reasoning, 0);
  assert.equal(billedApiTokens(tokens), 30);
});

test('reasoning_tokens null -> 0, no NaN', () => {
  const tokens = fromUsage(
    {
      prompt_tokens: 10,
      completion_tokens: 20,
      completion_tokens_details: { reasoning_tokens: null },
    },
    0
  );
  assert.equal(tokens.reasoning, 0);
});

test('reasoning_tokens 0 -> 0', () => {
  const tokens = fromUsage(
    {
      prompt_tokens: 10,
      completion_tokens: 20,
      completion_tokens_details: { reasoning_tokens: 0 },
    },
    0
  );
  assert.equal(tokens.reasoning, 0);
});

test('reasoning_tokens greater than output is clamped to output (subset guard)', () => {
  const tokens = fromUsage(
    {
      prompt_tokens: 10,
      completion_tokens: 20,
      completion_tokens_details: { reasoning_tokens: 999 },
    },
    0
  );
  assert.equal(tokens.reasoning, 20);
  assert.equal(billedApiTokens(tokens), 30);
});

test('DeepSeek-style top-level reasoning_tokens fallback is read', () => {
  const tokens = fromUsage(
    { prompt_tokens: 10, completion_tokens: 50, reasoning_tokens: 30 },
    0
  );
  assert.equal(tokens.reasoning, 30);
});

test('local tokens are tracked separately and never billed', () => {
  const tokens = fromUsage({ prompt_tokens: 10, completion_tokens: 20 }, 500);
  assert.equal(tokens.local, 500);
  assert.equal(billedApiTokens(tokens), 30);
  assert.equal(totalSystemTokens(tokens), 530);
});
