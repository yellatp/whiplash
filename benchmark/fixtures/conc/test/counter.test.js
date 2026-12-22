'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { increment, reset } = require('../src/counter.js');

test('concurrent increments are not lost', async () => {
  reset();
  await Promise.all([increment(5), increment(5)]);
  assert.equal(require('../src/counter.js').value, 10);
});
