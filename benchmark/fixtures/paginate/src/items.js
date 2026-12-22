'use strict';
// Seeded gap: listItems returns everything; no pagination.
const ALL = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, name: `item-${i + 1}` }));

function listItems({ limit, offset } = {}) {
  const start = Number(offset) || 0;
  const count = Number(limit);
  // BUG: ignores limit and offset, always returns everything.
  return ALL;
}
module.exports = { listItems, ALL };
