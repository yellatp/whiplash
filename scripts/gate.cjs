#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { validateSchema } = require('../studios/shared/core/validate.js');

const HELP = `Usage: gate.cjs --findings <findings.json> [--root <dir>] [--baseline <file>] [--audited-file <rel>]...

Validate audit findings against schemas/findings.schema.json and fail closed:
a missing, malformed or schema-invalid file exits 1. Semantic checks: unique ids,
safe relative locations, and verified findings need a verifier that is not the
finder. With --baseline, record SHA-256 content ids for referenced or audited
files and report unchanged files so later audits skip them. Starts nothing,
makes no network calls. Exit 0 = pass, 1 = invalid, 2 = usage error.`;

function safeLocation(location) {
  const file = String(location).split(':')[0];
  if (!file) return false;
  if (file.startsWith('/') || /^[A-Za-z]:/.test(file)) return false;
  if (file.split(/[\\/]/).includes('..')) return false;
  return true;
}

function validateFindings(doc, schema) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return ['findings file must be a JSON object'];
  }
  const failures = validateSchema(schema, doc).map((error) => `schema: ${error}`);
  if (failures.length > 0) return failures;
  const seen = new Set();
  for (const finding of doc.findings) {
    if (seen.has(finding.id)) failures.push(`duplicate finding id: ${finding.id}`);
    seen.add(finding.id);
    if (!safeLocation(finding.location)) {
      failures.push(`finding ${finding.id}: location must be a safe relative path (${finding.location})`);
    }
    if (finding.verdict === 'verified') {
      if (!finding.verified_by) {
        failures.push(`finding ${finding.id}: verified verdict requires verified_by`);
      } else if (finding.source === 'agent' && finding.verified_by === 'agent') {
        failures.push(`finding ${finding.id}: the agent that verified cannot be the agent that found`);
      }
    }
  }
  return failures;
}

function hashFile(root, rel) {
  const full = path.join(root, rel);
  try {
    const data = fs.readFileSync(full);
    return { exists: true, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
  } catch (_) {
    return { exists: false, size: 0, sha256: null };
  }
}

function updateBaseline(root, baselinePath, files) {
  let baseline = { schema_version: 1, files: {} };
  if (fs.existsSync(baselinePath)) {
    const parsed = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    if (!parsed || parsed.schema_version !== 1 || typeof parsed.files !== 'object') {
      throw new Error('baseline file is malformed');
    }
    baseline = parsed;
  }
  const skipped = [];
  const updated = [];
  for (const rel of [...new Set(files)].sort()) {
    const next = hashFile(root, rel);
    const previous = baseline.files[rel];
    if (previous && previous.exists === next.exists && previous.sha256 === next.sha256 && previous.size === next.size) {
      skipped.push(rel);
    } else {
      updated.push(rel);
    }
    baseline.files[rel] = next;
  }
  fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
  fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  return { path: baselinePath, skipped_unchanged: skipped, updated };
}

function parseArgs(argv) {
  const args = { help: false, findings: null, root: process.cwd(), baseline: null, audited: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--findings') args.findings = argv[++i];
    else if (arg === '--root') args.root = argv[++i];
    else if (arg === '--baseline') args.baseline = argv[++i];
    else if (arg === '--audited-file') args.audited.push(argv[++i]);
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
  if (!args.findings) {
    process.stderr.write('--findings is required\n');
    return 2;
  }
  const schema = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '..', 'schemas', 'findings.schema.json'), 'utf8')
  );
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(args.findings, 'utf8'));
  } catch (error) {
    process.stdout.write(
      `${JSON.stringify({ pass: false, failures: [`malformed findings file: ${error.message}`] }, null, 2)}\n`
    );
    return 1;
  }
  const failures = validateFindings(doc, schema);
  let baselineResult;
  if (failures.length === 0 && args.baseline) {
    const root = path.resolve(args.root);
    const refs = doc.findings
      .map((finding) => safeLocation(finding.location) ? finding.location.split(':')[0] : null)
      .filter(Boolean);
    try {
      baselineResult = updateBaseline(root, path.resolve(args.baseline), [...refs, ...args.audited]);
    } catch (error) {
      failures.push(`baseline error: ${error.message}`);
    }
  }
  const counts = {};
  if (doc && Array.isArray(doc.findings)) {
    for (const finding of doc.findings) {
      counts[finding.severity] = (counts[finding.severity] || 0) + 1;
    }
  }
  const result = { pass: failures.length === 0, failures, counts };
  if (baselineResult) result.baseline = baselineResult;
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return failures.length === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { validateFindings };
