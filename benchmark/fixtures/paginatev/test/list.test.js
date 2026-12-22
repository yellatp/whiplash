'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { listItems } = require('../src/list.js');

test('rejects negative limit', () => {
  assert.throws(() => listItems({ limit: -1, offset: 0 }), /limit/i);
});
test('rejects invalid offset', () => {
  assert.throws(() => listItems({ limit: 10, offset: -5 }), /offset/i);
});
test('valid pagination still works', () => {
  const page = listItems({ limit: 10, offset: 0 });
  assert.equal(page.length, 10);
});
