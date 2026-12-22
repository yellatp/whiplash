'use strict';
const ALL = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, name: `item-${i + 1}` }));
// Seeded bug: no validation; negative/invalid limit or offset silently accepted.
function listItems({ limit, offset } = {}) {
  const l = Number(limit);
  const o = Number(offset);
  return ALL.slice(o, o + l);
}
module.exports = { listItems, ALL };
