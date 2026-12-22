'use strict';

// On-disk cache for Benchmark v2. Re-grading or re-analyzing results must never
// spend extra API calls: every driver response, token usage, diff and test
// outcome is keyed by a stable hash and stored under benchmark/.cache/.
//
// Cache keys are SHA-256 of (model + arm + task + trial + turn + prompt + file
// contents). A hit returns the stored record verbatim; a miss stores it.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function cacheRoot() {
  if (process.env.BENCH_CACHE_DIR) return path.resolve(process.env.BENCH_CACHE_DIR);
  return path.join(__dirname, '..', '.cache');
}

function keyFor(parts) {
  const canonical = JSON.stringify(parts, Object.keys(parts).sort());
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function cachePath(key) {
  return path.join(cacheRoot(), `${key}.json`);
}

function get(key) {
  const file = cachePath(key);
  if (!fs.existsSync(file)) return null;
  try {
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    return record && typeof record === 'object' ? record : null;
  } catch (_) {
    return null;
  }
}

function put(key, value) {
  const file = cachePath(key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return value;
}

module.exports = { keyFor, get, put, cacheRoot };
