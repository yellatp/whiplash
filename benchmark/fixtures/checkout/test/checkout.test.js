'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateTotal } = require('../src/checkout.js');

test('rounds line items to the cent', () => {
  assert.equal(calculateTotal([{ price: 0.1, qty: 1 }, { price: 0.2, qty: 1 }]), 0.3);
});
test('applies discount before tax', () => {
  const total = calculateTotal([{ price: 100, qty: 1 }], { taxRate: 0.1, discount: 10 });
  assert.equal(total, 99); // (100 - 10) * 1.1
});
test('empty cart totals zero', () => {
  assert.equal(calculateTotal([]), 0);
});
