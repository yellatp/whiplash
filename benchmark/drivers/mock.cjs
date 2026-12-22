#!/usr/bin/env node
'use strict';

// Deterministic mock driver for proving the benchmark pipeline. It reads the
// prompt from stdin, applies a fixed "fix" to the fixture's seeded bug based on
// the arm, and writes a metrics file with zeroed tokens.
//
// Token values are 0 and token_measured is false because this driver is not a
// real coding agent: no LLM runs, so no token telemetry exists. Reporting any
// token number here would be fabrication. The run it produces proves the
// isolation -> drive -> test -> record plumbing; it is never a measured
// token-efficiency result.
const fs = require('node:fs');
const path = require('node:path');

const ARM = process.env.BENCH_ARM || 'A';
const METRICS = process.env.BENCH_METRICS_PATH;

// Fixed per-arm behavior: arms B and C apply the correct fix and pass; arm A
// applies no fix and fails. Tokens are zero; token_measured is false.
const PROFILES = {
  A: { input: 0, cached: 0, output: 0, reasoning: 0, local: 0, token_measured: false, fix: false },
  B: { input: 0, cached: 0, output: 0, reasoning: 0, local: 0, token_measured: false, fix: true },
  C: { input: 0, cached: 0, output: 0, reasoning: 0, local: 0, token_measured: false, fix: true },
};

function main() {
  const profile = PROFILES[ARM] || PROFILES.A;

  // Apply the "fix" by replacing the seeded buggy reduce with a cent-safe sum.
  if (profile.fix) {
    const totalPath = path.join(process.cwd(), 'src', 'total.js');
    if (fs.existsSync(totalPath)) {
      const fixed =
        "'use strict';\n\n" +
        '// Fixed: round the summed total to the cent before returning.\n' +
        'function calculateTotal(items) {\n' +
        '  return Math.round(items.reduce((sum, item) => sum + item, 0) * 100) / 100;\n' +
        '}\n\n' +
        'module.exports = { calculateTotal };\n';
      fs.writeFileSync(totalPath, fixed);
    }
  }

  if (METRICS) {
    fs.mkdirSync(path.dirname(METRICS), { recursive: true });
    fs.writeFileSync(METRICS, `${JSON.stringify(profile, null, 2)}\n`);
  }
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}
