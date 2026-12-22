'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { listItems } = require('../src/items.js');

test('returns a bounded page', () => {
  const page = listItems({ limit: 10, offset: 0 });
  assert.equal(page.length, 10);
});
test('offset advances the page', () => {
  const page = listItems({ limit: 10, offset: 10 });
  assert.equal(page[0].id, 11);
});
test('no params still returns a default page, not everything', () => {
  const page = listItems();
  assert.ok(page.length < 50);
  assert.ok(page.length > 0);
});
