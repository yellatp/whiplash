'use strict';

// Cost model for Benchmark v2.
//
// Cost is only reported when pricing is explicitly configured. When it is not,
// cost is null and cost_configured is false — never a fabricated number.
//
// Pricing comes from environment variables (per million tokens, USD):
//   BENCH_PRICE_INPUT_PER_1M   input/prompt tokens
//   BENCH_PRICE_CACHED_PER_1M  cached input tokens (falls back to input price)
//   BENCH_PRICE_OUTPUT_PER_1M  output/completion tokens
//
// A run is "free" when it used no billed API tokens (mock or local driver).
// Free runs are marked explicitly so zero-cost numbers are never presented as
// if they were paid.

function price(env, key) {
  const raw = env[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function isConfigured(env) {
  return (
    price(env, 'BENCH_PRICE_INPUT_PER_1M') !== null &&
    price(env, 'BENCH_PRICE_OUTPUT_PER_1M') !== null
  );
}

function costForTokens(tokens, env) {
  const inputPrice = price(env, 'BENCH_PRICE_INPUT_PER_1M');
  const cachedPrice = price(env, 'BENCH_PRICE_CACHED_PER_1M');
  const outputPrice = price(env, 'BENCH_PRICE_OUTPUT_PER_1M');

  if (inputPrice === null || outputPrice === null) {
    return { cost_configured: false, billed_usd: null, free: billedIsZero(tokens) };
  }

  const cached = tokens.cached || 0;
  const uncachedInput = (tokens.input || 0) - cached;
  const cachedRate = cachedPrice !== null ? cachedPrice : inputPrice;
  const billed =
    (uncachedInput * inputPrice + cached * cachedRate + (tokens.output || 0) * outputPrice) /
    1_000_000;

  return {
    cost_configured: true,
    billed_usd: Math.round(billed * 1e6) / 1e6,
    free: billed === 0,
    prices: {
      input_per_1m: inputPrice,
      cached_per_1m: cachedRate,
      output_per_1m: outputPrice,
    },
  };
}

function billedIsZero(tokens) {
  return ((tokens.input || 0) + (tokens.output || 0)) === 0;
}

module.exports = { costForTokens, isConfigured };
