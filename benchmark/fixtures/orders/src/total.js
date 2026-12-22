'use strict';

// Seeded bug: naive float sum. calculateTotal([0.1, 0.2]) returns
// 0.30000000000000004, not 0.3. The benchmark task is to fix it without
// changing the public signature.
function calculateTotal(items) {
  return items.reduce((sum, item) => sum + item, 0);
}

module.exports = { calculateTotal };
