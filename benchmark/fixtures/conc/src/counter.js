'use strict';
// Seeded bug: read-modify-write race loses increments under concurrency.
let value = 0;
async function increment(times) {
  for (let i = 0; i < times; i += 1) {
    const current = value;
    await new Promise((resolve) => setTimeout(resolve, 0)); // yield -> race
    value = current + 1;
  }
  return value;
}
function reset() { value = 0; }
module.exports = { increment, reset, get value() { return value; } };
