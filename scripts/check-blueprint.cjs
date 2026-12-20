#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: check-blueprint.cjs [--specs <dir>] [--out <file>] [--fail-on-gaps]

Run deterministic blueprint gap checks over .forge-kit/specs and write
blueprint-gaps.json. Reads any subset of ui-spec.json, flow-spec.json,
data-spec.json and analytics-spec.json. Reports gaps; never auto-fixes.
Exit 0 when the report is written, 1 only with --fail-on-gaps and gaps found.`;

const SPEC_FILES = {
  ui: 'ui-spec.json',
  flow: 'flow-spec.json',
  data: 'data-spec.json',
  analytics: 'analytics-spec.json',
};

const DATA_NEEDING_FEATURES = [
  'crud',
  'profile',
  'payments',
  'notifications',
  'settings',
  'admin',
  'file-upload',
  'analytics',
  'onboarding',
  'authentication',
];

function normalize(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function readSpecs(specsDir) {
  const specs = {};
  const gaps = [];
  for (const [key, filename] of Object.entries(SPEC_FILES)) {
    const file = path.join(specsDir, filename);
    if (!fs.existsSync(file)) {
      specs[key] = null;
      specs[`${key}Path`] = null;
      continue;
    }
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      specs[key] = null;
      gaps.push({
        rule: 'unreadable-spec',
        spec: key,
        subject: filename,
        message: `Cannot parse ${filename}: ${error.message}`,
      });
      continue;
    }
    specs[key] = data;
    specs[`${key}Path`] = file;
    if (!data || data.schema_version !== 1) {
      gaps.push({
        rule: 'unsupported-schema-version',
        spec: key,
        subject: filename,
        message: `${filename} has schema_version ${JSON.stringify(data && data.schema_version)}; this checker supports 1.`,
      });
    }
  }
  return { specs, gaps };
}

function entitiesOf(specs) {
  return (specs.data && specs.data.selections && specs.data.selections.entities) || [];
}

function entityNames(entities) {
  return entities.map((entity) => ({ id: entity.id, name: entity.name || entity.id }));
}

function featureNeedsEntity(feature) {
  const id = normalize(feature.id);
  return DATA_NEEDING_FEATURES.some((key) => id.includes(normalize(key)));
}

function featureHasEntity(feature, entities) {
  const text = normalize(`${feature.id} ${feature.label || ''}`);
  return entityNames(entities).some((entity) => {
    const keys = [normalize(entity.id), normalize(entity.name)].filter(Boolean);
    return keys.some((key) => text.includes(key) || key.includes(normalize(feature.id)));
  });
}

function screenEntities(screen, features) {
  const parts = [screen.id, screen.name, ...(screen.blocks || [])];
  for (const feature of features) {
    if ((feature.screens || []).includes(screen.id)) parts.push(feature.id, feature.label);
  }
  return normalize(parts.join(' '));
}

function checkGaps(specs) {
  const gaps = [];
  const flow = specs.flow && specs.flow.schema_version === 1 ? specs.flow.selections : null;
  const data = specs.data && specs.data.schema_version === 1 ? specs.data.selections : null;
  const analytics = specs.analytics && specs.analytics.schema_version === 1 ? specs.analytics.selections : null;
  const entities = (data && data.entities) || [];
  const screens = (flow && flow.screens) || [];
  const features = (flow && flow.features) || [];
  const transitions = (flow && flow.transitions) || [];
  const screenIds = new Set(screens.map((screen) => screen.id));

  if (flow) {
    for (const feature of features) {
      if (featureNeedsEntity(feature) && !featureHasEntity(feature, entities)) {
        gaps.push({
          rule: 'feature-needs-entity',
          spec: 'flow',
          subject: feature.id,
          message: `Feature "${feature.id}" needs a backing entity but no entity in the data spec matches it.`,
        });
      }
    }
    for (const entity of entities) {
      const used = screens.some((screen) => {
        const text = screenEntities(screen, features);
        return [normalize(entity.id), normalize(entity.name || '')].filter(Boolean).some((key) => text.includes(key));
      });
      if (!used) {
        gaps.push({
          rule: 'entity-unused-by-screen',
          spec: 'data',
          subject: entity.id,
          message: `Entity "${entity.id}" is not used by any screen or linked feature.`,
        });
      }
    }
    const outgoing = new Set(transitions.map((transition) => transition.from));
    for (const screen of screens) {
      if (!outgoing.has(screen.id) && !['end', 'error', 'empty'].includes(screen.type)) {
        gaps.push({
          rule: 'screen-no-exit',
          spec: 'flow',
          subject: screen.id,
          message: `Screen "${screen.id}" has no outgoing transition and is not an end, error or empty state.`,
        });
      }
    }
    const hasError = screens.some((screen) => screen.type === 'error');
    const hasEmpty = screens.some((screen) => screen.type === 'empty');
    if (!hasError || !hasEmpty) {
      gaps.push({
        rule: 'flow-missing-error-empty',
        spec: 'flow',
        subject: [!hasError ? 'error' : null, !hasEmpty ? 'empty' : null].filter(Boolean).join(','),
        message: `Flow is missing a first-class ${[!hasError ? 'error' : null, !hasEmpty ? 'empty' : null].filter(Boolean).join(' and ')} state.`,
      });
    }
  }

  if (analytics) {
    const entityIds = new Set(entities.map((entity) => entity.id));
    for (const event of analytics.events || []) {
      if (event.trigger_screen && !screenIds.has(event.trigger_screen)) {
        gaps.push({
          rule: 'analytics-unknown-screen',
          spec: 'analytics',
          subject: event.id,
          message: `Event "${event.id}" triggers on unknown screen "${event.trigger_screen}".`,
        });
      }
      if (event.entity && !entityIds.has(event.entity)) {
        gaps.push({
          rule: 'analytics-unknown-entity',
          spec: 'analytics',
          subject: event.id,
          message: `Event "${event.id}" references unknown entity "${event.entity}".`,
        });
      }
    }
  }

  const order = [
    'unsupported-schema-version',
    'unreadable-spec',
    'feature-needs-entity',
    'entity-unused-by-screen',
    'screen-no-exit',
    'flow-missing-error-empty',
    'analytics-unknown-screen',
    'analytics-unknown-entity',
  ];
  gaps.sort((a, b) => {
    const ra = order.indexOf(a.rule) - order.indexOf(b.rule);
    if (ra !== 0) return ra;
    return String(a.subject).localeCompare(String(b.subject));
  });
  return gaps;
}

function parseArgs(argv) {
  const args = { help: false, failOnGaps: false, specs: '.forge-kit/specs', out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--fail-on-gaps') args.failOnGaps = true;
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
    : path.join(path.dirname(specsDir), 'blueprint-gaps.json');
  const { specs, gaps: loadGaps } = readSpecs(specsDir);
  const gaps = [...loadGaps, ...checkGaps(specs)];
  const report = {
    schema_version: 1,
    specs_dir: specsDir,
    present: Object.keys(SPEC_FILES).filter((key) => specs[key] !== null),
    gaps,
  };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ pass: gaps.length === 0, out: outFile, gap_count: gaps.length, gaps }, null, 2)}\n`);
  if (args.failOnGaps && gaps.length > 0) return 1;
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { readSpecs, checkGaps, SPEC_FILES, DATA_NEEDING_FEATURES };
