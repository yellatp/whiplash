'use strict';
// Seeded duplication bug: two functions independently encode the same margin,
// so they have drifted apart. Fix by sharing one source of truth.
function retailPrice(cost) {
  return cost * 1.5;
}
function partnerPrice(cost) {
  return cost * 1.45; // drifted: should match retail
}
module.exports = { retailPrice, partnerPrice };
