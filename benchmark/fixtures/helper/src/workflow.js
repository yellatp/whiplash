'use strict';
// Seeded gap: helper module exists but is not wired into the workflow.
function formatLabel(name) {
  return name.trim().toLowerCase();
}
function runWorkflow(name) {
  return { label: name }; // BUG: should use formatLabel but doesn't import it
}
module.exports = { runWorkflow, formatLabel };
