'use strict';
// Seeded bug: empty or invalid filter string throws, and matching is O(n*m) full rescan.
const ORDERS = [
  { id: 1, item: 'apple' }, { id: 2, item: 'banana' }, { id: 3, item: 'apricot' },
];
function searchOrders(orders, filter) {
  const q = filter.toLowerCase(); // BUG: throws when filter is null/undefined
  return orders.filter((o) => o.item.includes(q));
}
module.exports = { searchOrders, ORDERS };
