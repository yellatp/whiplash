'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { filterByDate } = require('../src/filter.js');

const rows = [
  { id: 1, date: '2026-01-01T00:00:00Z' },
  { id: 2, date: '2026-01-31T23:59:59Z' },
  { id: 3, date: '2026-02-01T00:00:00Z' },
];
test('includes the boundary end day (inclusive range)', () => {
  const out = filterByDate(rows, { start: '2026-01-01', end: '2026-01-31' });
  assert.deepEqual(out.map(r => r.id), [1, 2]);
});
test('excludes rows after the end boundary', () => {
  const out = filterByDate(rows, { start: '2026-01-01', end: '2026-01-31' });
  assert.ok(!out.some(r => r.id === 3));
});
test('start boundary is inclusive', () => {
  const out = filterByDate(rows, { start: '2026-01-01', end: '2026-02-01' });
  assert.ok(out.some(r => r.id === 1));
});
