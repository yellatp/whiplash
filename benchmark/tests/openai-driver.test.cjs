'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DRIVER = path.join(ROOT, 'drivers', 'openai.cjs');

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function writeFixture(dir) {
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src', 'total.js'),
    "'use strict';\nfunction calculateTotal(items) {\n  return items.reduce((sum, item) => sum + item, 0);\n}\nmodule.exports = { calculateTotal };\n"
  );
}

function runDriver(port, dir, taskFiles = 'src/total.js') {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [DRIVER],
      {
        cwd: dir,
        env: {
          ...process.env,
          BENCH_OPENAI_BASE_URL: `http://127.0.0.1:${port}/v1`,
          BENCH_OPENAI_API_KEY: 'test-key',
          BENCH_OPENAI_MODEL: 'auto',
          BENCH_DEEPSEEK_API_KEY: '',
          BENCH_PRICE_INPUT_PER_1M: '',
          BENCH_PRICE_CACHED_PER_1M: '',
          BENCH_PRICE_OUTPUT_PER_1M: '',
          BENCH_QUOTA_FILE: path.join(dir, '.quota.json'),
          BENCH_CACHE_DIR: path.join(dir, '.cache'),
          BENCH_METRICS_PATH: path.join(dir, '.bench-metrics.json'),
          BENCH_TASK_FILES: taskFiles,
        },
      }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.write('fix the checkout total rounding');
    child.stdin.end();
  });
}

test('openai driver parses usage tokens and writes corrected files', async () => {
  const { server, port } = await startServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const parsed = JSON.parse(body);
      assert.equal(parsed.model, 'auto');
      assert.equal(req.headers.authorization, 'Bearer test-key');
      const corrected = [
        '###FILE src/total.js',
        "'use strict';",
        'function calculateTotal(items) {',
        '  return Math.round(items.reduce((s, i) => s + i, 0) * 100) / 100;',
        '}',
        'module.exports = { calculateTotal };',
        '###END',
      ].join('\n');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: corrected } }],
          usage: {
            prompt_tokens: 123,
            completion_tokens: 45,
            total_tokens: 168,
            prompt_tokens_details: { cached_tokens: 10 },
            completion_tokens_details: { reasoning_tokens: 5 },
          },
        })
      );
    });
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-openai-'));
  writeFixture(dir);
  const result = await runDriver(port, dir);
  server.closeAllConnections();
  server.close();

  assert.equal(result.code, 0, result.stdout + result.stderr);

  const metrics = JSON.parse(fs.readFileSync(path.join(dir, '.bench-metrics.json'), 'utf8'));
  assert.equal(metrics.token_measured, true);
  assert.equal(metrics.input, 123);
  assert.equal(metrics.output, 45);
  assert.equal(metrics.reasoning, 5);
  assert.equal(metrics.cached, 10);
  assert.ok(metrics.local > 0, 'local context tokens are estimated, not API-billed');
  assert.equal(metrics.cost.cost_configured, false); // no pricing in test env

  const fixed = fs.readFileSync(path.join(dir, 'src', 'total.js'), 'utf8');
  assert.match(fixed, /Math\.round/);
});

test('openai driver fails closed on non-200 and writes token_measured false', async () => {
  const { server, port } = await startServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'provider exploded' }));
    });
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-openai-'));
  writeFixture(dir);
  const result = await runDriver(port, dir);
  server.closeAllConnections();
  server.close();

  assert.equal(result.code, 0);
  const metrics = JSON.parse(fs.readFileSync(path.join(dir, '.bench-metrics.json'), 'utf8'));
  assert.equal(metrics.token_measured, false);
});

test('openai driver fails closed when assistant returns no file blocks', async () => {
  const { server, port } = await startServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'Sure, here is a plan...' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        })
      );
    });
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whiplash-openai-'));
  writeFixture(dir);
  const result = await runDriver(port, dir);
  server.closeAllConnections();
  server.close();

  assert.equal(result.code, 0);
  const metrics = JSON.parse(fs.readFileSync(path.join(dir, '.bench-metrics.json'), 'utf8'));
  assert.equal(metrics.token_measured, false);
  assert.match(metrics.error, /no ###FILE blocks/);
});
