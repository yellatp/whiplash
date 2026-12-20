#!/usr/bin/env node
'use strict';

const HELP = `Usage: user-prompt-submit.cjs [prompt] [--raw-input-file <file>]

Optional zero-dependency hook helper. Reads a prompt from argv, stdin text or a
JSON stdin object with a "prompt" or "message" field. Prints nothing for //raw
or simple requests. Prints {"additionalContext":"..."} when a request looks
multi-action or risky so the host can suggest /forge-kit:compile-directive. Makes no network
calls and changes no files.`;

function classify(text) {
  const prompt = String(text || '').trim();
  if (!prompt) return { kind: 'empty', output: null };
  if (/^\/\/raw(?:\s|$)/.test(prompt)) return { kind: 'raw', output: null };
  if (prompt.endsWith('?') || /^(?:explain|why|what|how does)\b/i.test(prompt)) {
    return { kind: 'question', output: null };
  }
  const actions = (prompt.match(/\b(?:add|fix|update|remove|delete|rename|refactor|build|create|implement)\b/gi) || []).length;
  const risky = /\b(?:drop|reset|force[- ]push|payment|auth|migration|schema|delete|production)\b/i.test(prompt);
  if (actions >= 2 || risky) {
    return {
      kind: 'candidate',
      output: {
        additionalContext:
          'This request looks multi-action or risky. Run /forge-kit:compile-directive to compile, lint and preview a directive before execution.',
      },
    };
  }
  return { kind: 'simple', output: null };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const positional = argv.find((arg) => !arg.startsWith('--'));
  let input = positional;
  if (input === undefined && !process.stdin.isTTY) {
    const data = require('node:fs').readFileSync(0, 'utf8');
    try {
      const parsed = JSON.parse(data);
      input = parsed.prompt || parsed.message || '';
    } catch (_) {
      input = data;
    }
  }
  const result = classify(input);
  if (result.output) process.stdout.write(`${JSON.stringify(result.output)}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { classify };
