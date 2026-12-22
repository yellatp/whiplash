'use strict';

// Minimal zero-dependency .env loader. Reads KEY=VALUE lines, supports # and
// blank lines, and does not overwrite variables already present in the
// environment (the process environment wins over the file).

const fs = require('node:fs');
const path = require('node:path');

function loadEnv(file) {
  const envPath = file || path.join(__dirname, '..', '.env');
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

function applyEnv(file) {
  const vars = loadEnv(file);
  for (const [key, value] of Object.entries(vars)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
  return vars;
}

module.exports = { loadEnv, applyEnv };
