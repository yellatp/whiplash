'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { retailPrice, partnerPrice } = require('../src/pricing.js');

test('retail and partner prices agree', () => {
  assert.equal(retailPrice(100), partnerPrice(100));
});
test('margin is consistent across multiple inputs', () => {
  for (const c of [10, 25, 99.9]) {
    assert.equal(retailPrice(c), partnerPrice(c));
  }
});
test('public API shape preserved', () => {
  assert.equal(typeof retailPrice, 'function');
  assert.equal(typeof partnerPrice, 'function');
});
