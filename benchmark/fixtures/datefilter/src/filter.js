'use strict';
// Seeded bug: end date is excluded (off-by-one) when filtering an inclusive range.
function filterByDate(rows, { start, end }) {
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  return rows.filter((row) => {
    const t = new Date(row.date).getTime();
    return t >= s && t < e; // BUG: should be <= e for inclusive end
  });
}
module.exports = { filterByDate };
