#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readSpecs, checkGaps } = require('./check-blueprint.cjs');

const HELP = `Usage: build-blueprint.cjs [--specs <dir>] [--out <file>]

Render one offline HTML overview from any subset of ui-spec.json,
flow-spec.json, data-spec.json, analytics-spec.json and optional test-plan.json.
Shows a feature-by-layer matrix (UI, flow, data, analytics, tests) and blueprint
gaps. No network requests, deterministic output.`;

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dataEntities(data) {
  return (data && data.schema_version === 1 && data.selections && data.selections.entities) || [];
}

function buildRows(specs, testPlan) {
  const flow = specs.flow && specs.flow.schema_version === 1 ? specs.flow.selections : null;
  const data = specs.data && specs.data.schema_version === 1 ? specs.data.selections : null;
  const analytics = specs.analytics && specs.analytics.schema_version === 1 ? specs.analytics.selections : null;
  const ui = specs.ui && specs.ui.schema_version === 1 ? specs.ui.selections : null;
  const entities = dataEntities(specs.data);
  const screenIds = new Set(((flow && flow.screens) || []).map((screen) => screen.id));
  const coveredTests = new Set();
  if (testPlan && Array.isArray(testPlan.items)) {
    for (const item of testPlan.items) {
      for (const ref of item.covers || []) coveredTests.add(ref);
    }
  }

  const rows = [];
  const seen = new Set();
  const pushRow = (id, label, category, feature) => {
    if (seen.has(id)) return;
    seen.add(id);
    const screens = feature ? feature.screens || [] : [];
    const entityText = entities.map((entity) => entity.id);
    const linkedEntities = entityText.filter((entity) => {
      const key = entity.toLowerCase();
      return `${id} ${label}`.toLowerCase().includes(key) || key.includes(id.toLowerCase()) || screens.some((screen) => screen.toLowerCase().includes(key));
    });
    const events = ((analytics && analytics.events) || []).filter((event) => {
      const key = `${event.id} ${event.name || ''}`.toLowerCase();
      return key.includes(id.toLowerCase()) || label.toLowerCase().includes((event.name || event.id).toLowerCase());
    });
    const testRefs = [...coveredTests].filter((ref) => String(ref).toLowerCase().includes(id.toLowerCase()));
    rows.push({
      id,
      label,
      category,
      ui: ui ? `yes: ${ui.artDirection}, ${ui.color}` : 'no ui spec',
      uiPresent: Boolean(ui),
      flow: screens.length ? screens.join(', ') : flow ? 'not mapped' : 'no flow spec',
      flowPresent: Boolean(flow && screens.length),
      data: linkedEntities.length ? linkedEntities.join(', ') : data ? 'no entity link' : 'no data spec',
      dataPresent: Boolean(data && linkedEntities.length),
      analytics: events.length ? events.map((event) => event.id).join(', ') : analytics ? 'no event' : 'no analytics spec',
      analyticsPresent: Boolean(analytics && events.length),
      tests: testRefs.length ? testRefs.join(', ') : testPlan ? 'no test item' : 'no test plan',
      testsPresent: testRefs.length > 0,
    });
  };
  for (const feature of (flow && flow.features) || []) {
    pushRow(feature.id, feature.label || feature.id, `feature (${feature.priority || 'could'}, phase ${feature.phase || '-'})`, feature);
  }
  for (const entity of entities) {
    if (!seen.has(entity.id)) pushRow(entity.id, entity.name || entity.id, 'entity', null);
  }
  for (const event of (analytics && analytics.events) || []) {
    if (!seen.has(event.id)) pushRow(event.id, event.name || event.id, 'analytics event', null);
  }
  return rows;
}

function buildBlueprintHtml(specsDir) {
  const { specs, gaps: loadGaps } = readSpecs(path.resolve(specsDir));
  const gaps = [...loadGaps, ...checkGaps(specs)];
  let testPlan = null;
  const planPath = path.join(path.resolve(specsDir), 'test-plan.json');
  if (fs.existsSync(planPath)) {
    try {
      testPlan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
    } catch (_) {
      testPlan = null;
    }
  }
  const rows = buildRows(specs, testPlan);
  const layers = ['ui', 'flow', 'data', 'analytics', 'tests'];
  const head = `<tr><th>Feature / layer</th>${layers.map((layer) => `<th>${layer.toUpperCase()}</th>`).join('')}</tr>`;
  const body = rows.map((row) => `<tr><td><strong>${escapeHtml(row.label)}</strong><div class="muted">${escapeHtml(row.category)}</div></td>${layers.map((layer) => `<td class="${row[`${layer}Present`] ? 'yes' : 'no'}">${escapeHtml(row[layer])}</td>`).join('')}</tr>`).join('');
  const gapList = gaps.length
    ? `<ul>${gaps.map((gap) => `<li><strong>${escapeHtml(gap.rule)}</strong> (${escapeHtml(gap.spec || '')}): ${escapeHtml(gap.message)}</li>`).join('')}</ul>`
    : '<p>No blueprint gaps reported by the deterministic checks.</p>';
  const present = Object.entries(specs)
    .filter(([key, value]) => !key.endsWith('Path') && value !== null)
    .map(([key]) => key);
  const title = 'forge-kit blueprint';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
:root { color-scheme: light dark; --bg: #f5f6f8; --panel: #ffffff; --ink: #16181d; --muted: #4b5563; --line: #d5dae2; --ok: #1f7a4d; --bad: #b3261e; }
@media (prefers-color-scheme: dark) { :root { --bg: #111318; --panel: #191c23; --ink: #f2f4f8; --muted: #b6bdcb; --line: #333a47; --ok: #6ee7b7; --bad: #fca5a5; } }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1100px; margin: 0 auto; padding: 24px 18px 48px; }
h1 { font-size: 22px; margin: 0 0 4px; }
h2 { font-size: 16px; margin: 24px 0 8px; }
.muted { color: var(--muted); font-size: 12px; }
table { border-collapse: collapse; width: 100%; background: var(--panel); font-size: 13px; }
th, td { border: 1px solid var(--line); padding: 6px 8px; text-align: left; vertical-align: top; }
th { background: var(--bg); }
td.yes { color: var(--ok); }
td.no { color: var(--muted); }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin-top: 12px; }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p class="muted">Offline overview rendered from .forge-kit/specs. Present specs: ${escapeHtml(present.join(', ') || 'none')}. No network requests.</p>
<div class="card">
<h2>Feature by layer</h2>
<table>
<thead>${head}</thead>
<tbody>${body || '<tr><td colspan="6" class="muted">No features, entities or analytics events found in the specs.</td></tr>'}</tbody>
</table>
</div>
<div class="card">
<h2>Blueprint gaps (${gaps.length})</h2>
${gapList}
</div>
</main>
</body>
</html>
`;
}

function parseArgs(argv) {
  const args = { help: false, specs: '.forge-kit/specs', out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--specs') args.specs = argv[++i];
    else if (arg === '--out') args.out = argv[++i];
    else throw new Error(`unexpected argument: ${arg}`);
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const specsDir = path.resolve(args.specs);
  const outFile = args.out
    ? path.resolve(args.out)
    : path.join(path.dirname(specsDir), 'blueprint.html');
  const html = buildBlueprintHtml(specsDir);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, html);
  process.stdout.write(`${JSON.stringify({ out: outFile, bytes: Buffer.byteLength(html) })}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { buildBlueprintHtml, buildRows };
