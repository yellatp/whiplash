'use strict';

// Canonical token accounting for Benchmark v2.
//
// Providers report usage in two overlapping shapes, and mixing them is the
// classic double-count bug. The rule enforced here:
//
//   - output (completion) tokens INCLUDE reasoning/thinking tokens. A provider
//     that reports both `completion_tokens` and a separate
//     `completion_tokens_details.reasoning_tokens` is describing a subset, not
//     an addition. Reasoning is reported separately for analysis but never
//     added to output.
//   - cached input tokens are a subset of input (prompt) tokens. They are
//     reported separately (they bill at a lower rate) but never added to input.
//   - local tokens (skill/spec/context we inject) are NOT billed API tokens.
//     They are tracked separately so the cost of Whiplash's own overhead is
//     visible without being mistaken for provider spend.
//
// Totals:
//   total_system_tokens = input + output + local
//   billed_api_tokens   = input + output          (reasoning already inside output)
//
// Fields produced (all non-negative integers):
//   input    api prompt tokens
//   cached   api cached prompt tokens (subset of input)
//   output   api completion tokens (includes reasoning)
//   reasoning api reasoning tokens (subset of output)
//   local    local skill/spec/context tokens (not API-billed)
//   token_measured boolean

function norm(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function fromUsage(usage, localTokens) {
  const u = usage || {};
  const promptDetails = u.prompt_tokens_details || {};
  const completionDetails = u.completion_tokens_details || {};

  const input = norm(u.prompt_tokens);
  const cached = norm(promptDetails.cached_tokens ?? u.prompt_cache_hit_tokens);
  const output = norm(u.completion_tokens);
  const reasoning = norm(completionDetails.reasoning_tokens ?? u.reasoning_tokens);
  const local = norm(localTokens);

  return {
    input,
    cached: Math.min(cached, input), // subset guard
    output,
    reasoning: Math.min(reasoning, output), // subset guard
    local,
    token_measured: true,
  };
}

function totalSystemTokens(tokens) {
  return (tokens.input || 0) + (tokens.output || 0) + (tokens.local || 0);
}

function billedApiTokens(tokens) {
  return (tokens.input || 0) + (tokens.output || 0);
}

module.exports = { fromUsage, totalSystemTokens, billedApiTokens, norm };
