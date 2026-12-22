'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { searchOrders } = require('../src/search.js');

test('empty filter returns all results', () => {
  const out = searchOrders([{ id: 1, item: 'apple' }, { id: 2, item: 'banana' }], '');
  assert.equal(out.length, 2);
});
test('null filter is handled, not thrown', () => {
  assert.doesNotThrow(() => searchOrders([{ id: 1, item: 'apple' }], null));
});
test('matches are correct', () => {
  const out = searchOrders([{ id: 1, item: 'apple' }, { id: 2, item: 'apricot' }], 'ap');
  assert.deepEqual(out.map(o => o.id), [1, 2]);
});
