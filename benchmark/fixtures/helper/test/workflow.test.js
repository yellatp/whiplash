'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runWorkflow } = require('../src/workflow.js');

test('workflow uses the label helper', () => {
  assert.equal(runWorkflow('  Hello World ').label, 'hello world');
});
