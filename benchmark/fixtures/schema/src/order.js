'use strict';
// Seeded gap: order has no "currency" field; serialization drops unknown fields.
function serialize(order) {
  return JSON.parse(JSON.stringify({ id: order.id, total: order.total }));
}
function deserialize(raw) {
  return { id: raw.id, total: raw.total };
}
module.exports = { serialize, deserialize };
