'use strict';

// Rate limiting, retry backoff, and quota caps for Benchmark v2.
//
// Environment controls (defaults are conservative for free/low-cost quotas):
//   BENCH_MAX_CALLS        hard cap on total API calls per batch (default 20)
//   BENCH_MAX_SPEND_USD    hard cap on billed spend per batch (default 0.50)
//   BENCH_RATE_MS          minimum delay between calls (default 1000)
//   BENCH_RETRY_MAX        retries on rate-limit/5xx (default 3)
//   BENCH_RETRY_BASE_MS    backoff base (default 1000)
//
// State is PERSISTED to disk (BENCH_QUOTA_FILE, default benchmark/.quota.json)
// so the caps accumulate across a whole batch even though the driver is a
// fresh process per turn. Without persistence, a 20-call cap would never trip.

const fs = require('node:fs');
const path = require('node:path');

function quotaFile() {
  if (process.env.BENCH_QUOTA_FILE) return path.resolve(process.env.BENCH_QUOTA_FILE);
  return path.join(__dirname, '..', '.quota.json');
}

function loadState() {
  const file = quotaFile();
  if (!fs.existsSync(file)) return { calls: 0, spendUsd: 0, lastCallAt: 0 };
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      calls: Number(s.calls) || 0,
      spendUsd: Number(s.spendUsd) || 0,
      lastCallAt: Number(s.lastCallAt) || 0,
    };
  } catch (_) {
    return { calls: 0, spendUsd: 0, lastCallAt: 0 };
  }
}

function saveState(state) {
  const file = quotaFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
}

let state = loadState();

function readEnv() {
  const num = (key, fallback) => {
    const raw = process.env[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    maxCalls: num('BENCH_MAX_CALLS', 20),
    maxSpend: num('BENCH_MAX_SPEND_USD', 0.5),
    rateMs: num('BENCH_RATE_MS', 1000),
    retryMax: num('BENCH_RETRY_MAX', 3),
    retryBaseMs: num('BENCH_RETRY_BASE_MS', 1000),
  };
}

function recordCall(spendUsd) {
  state = loadState(); // re-read so concurrent-ish processes see latest
  state.calls += 1;
  state.spendUsd += spendUsd || 0;
  state.lastCallAt = Date.now();
  saveState(state);
}

function recordSpend(spendUsd) {
  state = loadState();
  state.spendUsd += spendUsd || 0;
  saveState(state);
}

function exceeded() {
  state = loadState();
  const env = readEnv();
  if (state.calls >= env.maxCalls) {
    return `call cap reached (${state.calls}/${env.maxCalls})`;
  }
  if (env.maxSpend > 0 && state.spendUsd >= env.maxSpend) {
    return `spend cap reached ($${state.spendUsd.toFixed(4)}/$${env.maxSpend})`;
  }
  return null;
}

async function pace() {
  const env = readEnv();
  const elapsed = Date.now() - state.lastCallAt;
  if (state.lastCallAt > 0 && elapsed < env.rateMs) {
    await new Promise((resolve) => setTimeout(resolve, env.rateMs - elapsed));
  }
}

async function backoff(attempt) {
  const env = readEnv();
  const delay = env.retryBaseMs * Math.pow(2, attempt);
  await new Promise((resolve) => setTimeout(resolve, delay));
}

function reset() {
  const file = quotaFile();
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  state = { calls: 0, spendUsd: 0, lastCallAt: 0 };
}

module.exports = {
  recordCall,
  recordSpend,
  exceeded,
  pace,
  backoff,
  reset,
  readEnv,
  quotaFile,
  get state() {
    return state;
  },
};
