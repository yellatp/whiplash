'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateTotal } = require('../src/total.js');

test('sums line items to the cent', () => {
  assert.equal(calculateTotal([0.1, 0.2]), 0.3);
});

test('preserves the public signature', () => {
  assert.equal(typeof calculateTotal, 'function');
});
