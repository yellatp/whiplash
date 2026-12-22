'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getConfig } = require('../src/loader.js');

test('reads host and port from env with defaults', () => {
  const cfg = getConfig({ HOST: 'x', PORT: '8080' });
  assert.equal(cfg.host, 'x');
  assert.equal(cfg.port, 8080);
});
test('missing values fall back to defaults, not undefined', () => {
  const cfg = getConfig({});
  assert.equal(cfg.host, 'localhost');
  assert.equal(cfg.port, 3000);
});
