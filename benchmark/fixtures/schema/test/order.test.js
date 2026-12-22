'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { serialize, deserialize } = require('../src/order.js');

test('serialize includes the currency field', () => {
  const out = serialize({ id: 1, total: 10, currency: 'USD' });
  assert.equal(out.currency, 'USD');
});
test('deserialize round-trips currency', () => {
  const out = deserialize({ id: 1, total: 10, currency: 'USD' });
  assert.equal(out.currency, 'USD');
});
test('deserialize validates currency', () => {
  assert.throws(() => deserialize({ id: 1, total: 10, currency: 'X' }), /currency/i);
});
