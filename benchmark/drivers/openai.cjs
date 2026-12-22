#!/usr/bin/env node
'use strict';

// OpenAI-compatible benchmark driver, Benchmark v2.
//
// Single-turn patch driver: it makes one chat completion call, asks the model
// to return corrected file contents, applies them, and reports measured token
// buckets and (when pricing is configured) estimated billed cost.
//
// The runner orchestrates follow-up turns by invoking this driver once per
// turn; per-turn token buckets are summed by the runner, so reasoning tokens
// are never double-counted against output.
//
// Token buckets use lib/token-model.cjs: reasoning is a SUBSET of output,
// cached is a SUBSET of input, and local skill/context tokens are tracked
// separately from billed API tokens.
//
// Configuration (environment, or benchmark/.env):
//   BENCH_OPENAI_BASE_URL / BENCH_OPENAI_API_KEY / BENCH_OPENAI_MODEL  gateway
//   BENCH_DEEPSEEK_API_KEY / BENCH_DEEPSEEK_MODEL                      native
//   BENCH_TASK_FILES       comma-separated files to fix (set by runner)
//   BENCH_TURN             turn number (set by runner, for cache key)
//   BENCH_FEEDBACK         test/error output from the previous turn
//
// Quota (lib/quota.cjs): BENCH_MAX_CALLS, BENCH_MAX_SPEND_USD, BENCH_RATE_MS,
// BENCH_RETRY_MAX, BENCH_RETRY_BASE_MS.

const fs = require('node:fs');
const path = require('node:path');
const { applyEnv } = require('../lib/loadenv.cjs');
const { fromUsage, totalSystemTokens } = require('../lib/token-model.cjs');
const { costForTokens } = require('../lib/cost-model.cjs');
const { loadSkillPrompt } = require('../lib/skill-loader.cjs');
const cache = require('../lib/cache.cjs');
const quota = require('../lib/quota.cjs');

applyEnv();

const DEEPSEEK_KEY = (process.env.BENCH_DEEPSEEK_API_KEY || '').trim();
const BASE_URL = (
  DEEPSEEK_KEY
    ? 'https://api.deepseek.com'
    : process.env.BENCH_OPENAI_BASE_URL || 'http://localhost:2099/v1'
).replace(/\/+$/, '');
const API_KEY = DEEPSEEK_KEY || process.env.BENCH_OPENAI_API_KEY || '';
const MODEL = DEEPSEEK_KEY
  ? process.env.BENCH_DEEPSEEK_MODEL || 'deepseek-flash'
  : process.env.BENCH_OPENAI_MODEL || 'auto';
const METRICS = process.env.BENCH_METRICS_PATH;

const SYSTEM = [
  'You are a coding agent. Fix the repository to satisfy the task.',
  'Read each provided file, then output the complete corrected content of every',
  'file you change, in this exact format and nothing else:',
  '',
  '###FILE <path relative to repo root>',
  '<full corrected file content>',
  '###END',
  '',
  'Do not output explanations, diff hunks, or code fences outside that format.',
  'Preserve the existing public API unless the task says to change it.',
].join('\n');

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function fail(message) {
  const metrics = {
    input: 0, cached: 0, output: 0, reasoning: 0, local: 0,
    token_measured: false, error: message,
  };
  if (METRICS) {
    fs.mkdirSync(path.dirname(METRICS), { recursive: true });
    fs.writeFileSync(METRICS, `${JSON.stringify(metrics, null, 2)}\n`);
  }
  process.stderr.write(`${message}\n`);
  return 0;
}

function parseFiles(content) {
  const files = {};
  const lines = content.split(/\r?\n/);
  let current = null;
  let buffer = [];
  for (const line of lines) {
    const match = /^###FILE\s+(.+?)\s*$/.exec(line);
    if (match) {
      if (current) files[current] = buffer.join('\n');
      current = match[1].trim();
      buffer = [];
    } else if (/^###END\s*$/.test(line)) {
      if (current) files[current] = buffer.join('\n');
      current = null;
      buffer = [];
    } else if (current) {
      buffer.push(line);
    }
  }
  if (current) files[current] = buffer.join('\n');
  return files;
}

function estimateLocalTokens(systemText, injectedText) {
  // Local context/skill tokens are not API-billed; a char/4 estimate is used
  // and explicitly labeled an estimate, never presented as provider telemetry.
  return Math.ceil(((systemText || '').length + (injectedText || '').length) / 4);
}

async function callApi(body) {
  const headers = { 'content-type': 'application/json' };
  if (API_KEY) headers.authorization = `Bearer ${API_KEY}`;

  const cap = quota.exceeded();
  if (cap) throw new Error(`quota ${cap}`);

  await quota.pace();

  const retryMax = quota.readEnv().retryMax;
  let lastError = null;
  for (let attempt = 0; attempt <= retryMax; attempt += 1) {
    if (attempt > 0) await quota.backoff(attempt - 1);
    let response;
    try {
      response = await fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
    } catch (error) {
      lastError = error;
      continue;
    }
    // Retry on rate limit and server errors; fail fast on auth/validation.
    if (response.status === 429 || response.status >= 500) {
      lastError = new Error(`HTTP ${response.status}`);
      continue;
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`API returned ${response.status}: ${text.slice(0, 400)}`);
    }
    const data = await response.json();
    // Count the call now; billed spend is recorded after cost is computed.
    quota.recordCall(0);
    return data;
  }
  throw lastError || new Error('API request failed after retries');
}

async function main() {
  const prompt = readStdin();
  const taskFiles = (process.env.BENCH_TASK_FILES || '')
    .split(',')
    .map((file) => file.trim())
    .filter(Boolean);
  if (taskFiles.length === 0) return fail('no BENCH_TASK_FILES provided');

  const fileContents = [];
  for (const rel of taskFiles) {
    const full = path.join(process.cwd(), rel);
    if (!fs.existsSync(full)) return fail(`target file missing: ${rel}`);
    fileContents.push(`--- ${rel} ---\n${fs.readFileSync(full, 'utf8')}`);
  }

  const feedback = (process.env.BENCH_FEEDBACK || '').trim();
  const userContent =
    `Task:\n${prompt}\n\nRepository files:\n\n${fileContents.join('\n\n')}` +
    (feedback ? `\n\nPrevious attempt test/error output:\n${feedback}` : '');

  // Skills flag: when enabled and the task names a skill, inject the real
  // skill's Overview/Process/Hard-rules as extra system context. This text is
  // LOCAL (non-billed) and counted separately from API tokens.
  let systemPrompt = SYSTEM;
  let skillText = '';
  if (process.env.BENCH_SKILLS === '1' && process.env.BENCH_SKILL_NAME) {
    skillText = loadSkillPrompt(process.env.BENCH_SKILL_NAME) || '';
    if (skillText) {
      systemPrompt = `${SYSTEM}\n\nApply this operational skill:\n${skillText}`;
    }
  }

  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
  };

  // Cache key includes task id, arm, trial, skills, turn, prompt, file
  // contents, feedback and model, so a replay of the exact same trial never
  // re-spends an API call, and distinct trials never collide.
  const cacheKey = cache.keyFor({
    baseUrl: BASE_URL,
    model: MODEL,
    task: process.env.BENCH_TASK || '',
    arm: process.env.BENCH_ARM || '',
    trial: process.env.BENCH_TRIAL || '1',
    skills: process.env.BENCH_SKILLS || '0',
    skillText,
    turn: process.env.BENCH_TURN || '1',
    prompt,
    files: fileContents.join('\n\n'),
    feedback,
  });
  const cached = cache.get(cacheKey);
  let data = cached ? cached.data : null;
  const fromCache = Boolean(cached);

  if (!data) {
    try {
      data = await callApi(body);
    } catch (error) {
      return fail(error.message);
    }
    cache.put(cacheKey, { data });
  }

  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : null;
  if (typeof content !== 'string' || !content.trim()) {
    return fail('API returned no assistant content');
  }

  const files = parseFiles(content);
  if (Object.keys(files).length === 0) {
    return fail('no ###FILE blocks found in assistant response');
  }
  for (const [rel, corrected] of Object.entries(files)) {
    if (!taskFiles.includes(rel)) {
      return fail(`assistant changed a file outside BENCH_TASK_FILES: ${rel}`);
    }
    const full = path.join(process.cwd(), rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, corrected.endsWith('\n') ? corrected : `${corrected}\n`);
  }

  const tokens = fromUsage(data.usage, estimateLocalTokens(systemPrompt, fileContents.join('\n\n')));
  const cost = costForTokens(tokens, process.env);
  // Only a cache MISS bills the provider; a cached replay adds no spend.
  if (!fromCache && cost.cost_configured && cost.billed_usd !== null && cost.billed_usd > 0) {
    quota.recordSpend(cost.billed_usd);
  }
  const metrics = {
    ...tokens,
    cost,
    from_cache: fromCache,
    model: MODEL,
    error: null,
  };

  if (METRICS) {
    fs.mkdirSync(path.dirname(METRICS), { recursive: true });
    fs.writeFileSync(METRICS, `${JSON.stringify(metrics, null, 2)}\n`);
  }
  return 0;
}

if (require.main === module) {
  main().then((code) => process.exit(code));
}

module.exports = { parseFiles, SYSTEM, estimateLocalTokens };
