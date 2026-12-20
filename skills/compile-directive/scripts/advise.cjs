#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validateSchema, loadDirectiveSchema } = require('./lint-directive.cjs');

const HELP = `Usage: advise.cjs [--root <dir>] [--directive <file>]

Print the plan, agent count, time and cost estimate, and questions for the user
before a mission starts. Starts nothing, spawns nothing, makes no network calls.
When no measured data exists, time and cost say "not measured".`;

function loadJson(file, label) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function buildAdvice(directive) {
  const full = directive.complexity === 'full';
  const actions = Array.isArray(directive.actions) ? directive.actions : [];
  const scopeIn = Array.isArray(directive.scope_in) ? directive.scope_in : [];
  const scopeOut = Array.isArray(directive.scope_out) ? directive.scope_out : [];
  const commands = Array.isArray(directive.acceptance_commands)
    ? directive.acceptance_commands
    : [];
  const budget = directive.budget || {};

  const agents = [{ name: 'executor', role: directive.role }];
  if (full) agents.push({ name: 'verifier', role: 'independent-read-only' });

  const plan = [
    `Executor (${directive.role}, authority ${directive.authority}) receives the directive, RAW_INTENT and context facts.`,
  ];
  if (full) {
    plan.push(`Create git worktree ../.forge-kit-wt/${directive.directive_id} before any edit (full mission).`);
  }
  plan.push(
    `Apply ${actions.length} action(s) inside ${scopeIn.length} scope pattern(s); budget ${budget.max_files_changed} file(s) and ${budget.max_retries} retry.`
  );
  if (full) {
    plan.push('Independent verifier reviews the diff; the executor does not verify its own work.');
  }
  plan.push(
    `verify.cjs re-runs ${commands.length} acceptance command(s), checks scope, budget and authority, and writes the baseline.`
  );
  plan.push('On verification failure, retry once; on second failure stop and ask the human.');

  const questions = [
    `Approve the plan and ${agents.length} agent(s) before any agent starts?`,
  ];
  if (full) {
    questions.push(
      `Approve work in git worktree ../.forge-kit-wt/${directive.directive_id}?`
    );
  }
  questions.push(
    `Confirm SCOPE.IN (${scopeIn.join(', ') || 'none'}) and SCOPE.OUT (${scopeOut.join(', ') || 'none'})?`
  );
  questions.push(
    `Confirm acceptance commands: ${commands.join('; ') || 'none (binary criteria reviewed by the verifier)'}?`
  );

  return {
    schema_version: 1,
    directive_id: directive.directive_id,
    title: directive.title,
    complexity: directive.complexity,
    role: directive.role,
    authority: directive.authority,
    agent_count: agents.length,
    agents,
    plan,
    estimate: {
      time: 'not measured',
      cost: 'not measured',
      basis: 'No measured runs exist for this repository yet; no numeric forecast is given.',
    },
    questions,
    starts_nothing: true,
  };
}

function parseArgs(argv) {
  const args = { help: false, root: process.cwd(), directive: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--root') {
      i += 1;
      if (i >= argv.length) throw new Error('--root requires a directory');
      args.root = argv[i];
    } else if (arg === '--directive') {
      i += 1;
      if (i >= argv.length) throw new Error('--directive requires a file');
      args.directive = argv[i];
    } else throw new Error(`unexpected argument: ${arg}`);
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const root = path.resolve(args.root);
  const directivePath =
    args.directive || path.join(root, '.forge-kit', 'directive.json');
  let directive;
  try {
    directive = loadJson(directivePath, 'directive');
  } catch (error) {
    process.stderr.write(`cannot read directive: ${error.message}\n`);
    return 2;
  }
  let schema;
  try {
    schema = loadDirectiveSchema(directive && directive.schema_version);
  } catch (error) {
    process.stderr.write(`invalid directive: ${error.message}\n`);
    return 2;
  }
  const errors = validateSchema(schema, directive);
  if (errors.length > 0) {
    process.stderr.write(`invalid directive:\n${errors.join('\n')}\n`);
    return 2;
  }
  process.stdout.write(`${JSON.stringify(buildAdvice(directive), null, 2)}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { buildAdvice };
