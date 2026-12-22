'use strict';
// Seeded bugs: (1) float rounding of line items, (2) tax computed before discount.
function calculateTotal(items, { taxRate = 0, discount = 0 } = {}) {
  let subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const withTax = subtotal * (1 + taxRate);   // BUG: tax before discount
  return withTax - discount;
}
module.exports = { calculateTotal };
