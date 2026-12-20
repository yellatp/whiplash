#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validateSchema } = require('../studios/shared/core/validate.js');
const { checkTokens } = require('../studios/shared/core/tokens.js');

const HELP = `Usage: check-tokens.cjs --spec <ui-spec.json> --css <file>

Verify that a project's CSS custom properties match the tokens in the UI spec.
Exit 0 = match, 1 = schema error or token mismatch, 2 = usage or file error.`;

function parseArgs(argv) {
  const args = { help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--spec') args.spec = argv[++i];
    else if (arg === '--css') args.css = argv[++i];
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
  if (!args.spec || !args.css) {
    process.stderr.write('--spec and --css are required\n');
    return 2;
  }
  let spec;
  let css;
  let schema;
  try {
    spec = JSON.parse(fs.readFileSync(args.spec, 'utf8'));
    css = fs.readFileSync(args.css, 'utf8');
    schema = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '..', 'studios', 'ui', 'schema', 'ui-spec.schema.json'), 'utf8')
    );
  } catch (error) {
    process.stderr.write(`cannot read input: ${error.message}\n`);
    return 2;
  }
  const schemaErrors = validateSchema(schema, spec);
  if (schemaErrors.length > 0) {
    process.stdout.write(`${JSON.stringify({ pass: false, failures: schemaErrors }, null, 2)}\n`);
    return 1;
  }
  const result = checkTokens(spec, css);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.pass ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { main };
