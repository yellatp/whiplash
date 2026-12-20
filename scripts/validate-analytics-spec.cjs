#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validateSchema } = require('../studios/shared/core/validate.js');

const HELP = `Usage: validate-analytics-spec.cjs --spec <analytics-spec.json> [--schema <file>]

Validate an analytics spec against schemas/analytics-spec.schema.json and the
privacy rules: every PII event or property requires consent_required true, and
raw identifier properties require raw_identifiers_allowed true. Exit 0 = pass,
1 = invalid, 2 = usage or file error.`;

function privacyFailures(spec) {
  const failures = [];
  const selections = (spec && spec.selections) || {};
  const privacy = selections.privacy || {};
  for (const event of selections.events || []) {
    if (event.pii && event.consent_required !== true) {
      failures.push(`privacy: event "${event.id}" is PII and must set consent_required true`);
    }
    for (const prop of event.properties || []) {
      if (prop.pii && prop.consent_required !== true) {
        failures.push(`privacy: property "${event.id}.${prop.name}" is PII and must set consent_required true`);
      }
      if (
        /(^|_)(email|phone|user_id|account_id|ssn|address)(_|$)/i.test(prop.name) &&
        privacy.raw_identifiers_allowed !== true &&
        prop.pii !== true
      ) {
        failures.push(`privacy: raw identifier property "${event.id}.${prop.name}" must be flagged PII or removed`);
      }
    }
  }
  if (privacy.consent_gating !== true && privacy.consent_required === true && (selections.events || []).some((event) => event.consent_required)) {
    failures.push('privacy: consent_required is used but consent_gating is false');
  }
  return failures;
}

function validateSpec(spec, schema) {
  const failures = validateSchema(schema, spec).map((error) => `schema: ${error}`);
  if (failures.length === 0) failures.push(...privacyFailures(spec));
  return failures;
}

function parseArgs(argv) {
  const args = { help: false, spec: null, schema: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--spec') args.spec = argv[++i];
    else if (arg === '--schema') args.schema = argv[++i];
    else if (!arg.startsWith('--') && !args.spec) args.spec = arg;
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
  if (!args.spec) {
    process.stderr.write('--spec is required\n');
    return 2;
  }
  const schemaPath =
    args.schema || path.resolve(__dirname, '..', 'schemas', 'analytics-spec.schema.json');
  let spec;
  let schema;
  try {
    spec = JSON.parse(fs.readFileSync(args.spec, 'utf8'));
    schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  } catch (error) {
    process.stderr.write(`cannot read input: ${error.message}\n`);
    return 2;
  }
  const failures = validateSpec(spec, schema);
  process.stdout.write(`${JSON.stringify({ pass: failures.length === 0, failures }, null, 2)}\n`);
  return failures.length === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { validateSpec, privacyFailures };
