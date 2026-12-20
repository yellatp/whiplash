#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: lint-directive.cjs --directive <file> --context <file> (--raw <text> | --raw-file <file>)

Gate the directive before preview. Validates the directive against
schemas/directive.schema.json, requires schema_version first, fails when any
scope path, action path or command is absent from both the context JSON and the
raw user text, and rejects literal credentials. Exit 0 = pass, 1 = fail.`;

const REQUIRED_FIELDS = [
  'schema_version',
  'directive_id',
  'title',
  'project_id',
  'role',
  'mode',
  'complexity',
  'authority',
  'raw_intent',
  'objective',
  'scope_in',
  'scope_out',
  'actions',
  'constraints',
  'budget',
  'acceptance',
  'acceptance_commands',
  'assumptions',
];

const ROLE_AUTHORITY = {
  investigator: 'read_only',
  builder: 'scoped_write',
  qa: 'test_only',
};

const VERBS = new Set([
  'INSPECT',
  'TRACE',
  'PROFILE',
  'IDENTIFY',
  'REPRODUCE',
  'FIX',
  'IMPLEMENT',
  'REFACTOR',
  'ADD',
  'REMOVE',
  'PRESERVE',
  'REJECT',
  'VERIFY',
  'RUN',
  'REPORT',
]);

const EXTENSIONS =
  'py|js|mjs|cjs|ts|tsx|jsx|json|md|yml|yaml|toml|go|rs|java|rb|css|scss|' +
  'html|sh|sql|txt|lock|cfg|ini|env|xml|csv|svg|vue|svelte|php|kt|swift';

const SLASH_PATH_RE =
  /(?<![\w./-])((?:\.{0,2}\/)?(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.*-]+)/g;
const FILE_RE = new RegExp(
  `(?<![\\w/.-])([A-Za-z_][\\w-]*\\.(?:${EXTENSIONS}))(?![A-Za-z0-9])`,
  'g'
);
const BACKTICK_RE = /`([^`]+)`/g;
const RUN_ACTION_RE = /\bRUN\s+(.+?)(?:\s*->|$)/g;
const RUN_ACCEPT_RE = /^\s*RUN:\s*(.+?)\s*->\s*exit\s+0\s*$/;

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\b(?:api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*["']?[A-Za-z0-9_\-./+]{8,}/i,
];

const SUPPORTED_KEYWORDS = new Set([
  '$schema',
  'title',
  'description',
  'default',
  'type',
  'const',
  'enum',
  'required',
  'properties',
  'additionalProperties',
  'items',
  'minItems',
  'minLength',
  'minimum',
  'maximum',
  'pattern',
]);

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function typeMatches(type, data) {
  switch (type) {
    case 'object':
      return data !== null && typeof data === 'object' && !Array.isArray(data);
    case 'array':
      return Array.isArray(data);
    case 'string':
      return typeof data === 'string';
    case 'integer':
      return typeof data === 'number' && Number.isInteger(data);
    case 'number':
      return typeof data === 'number' && Number.isFinite(data);
    case 'boolean':
      return typeof data === 'boolean';
    case 'null':
      return data === null;
    default:
      return false;
  }
}

function validateSchema(schema, data, at = '$', errors = []) {
  if (schema === true) return errors;
  if (schema === false) {
    errors.push(`${at}: schema is false`);
    return errors;
  }
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    errors.push(`${at}: schema node must be an object or boolean`);
    return errors;
  }
  for (const key of Object.keys(schema)) {
    if (!SUPPORTED_KEYWORDS.has(key)) {
      errors.push(`${at}: unsupported schema keyword "${key}"`);
      return errors;
    }
  }
  if (Object.prototype.hasOwnProperty.call(schema, 'const')) {
    if (!deepEqual(data, schema.const)) {
      errors.push(`${at}: value must equal ${JSON.stringify(schema.const)}`);
    }
  }
  if (Array.isArray(schema.enum)) {
    if (!schema.enum.some((value) => deepEqual(value, data))) {
      errors.push(`${at}: value must be one of ${JSON.stringify(schema.enum)}`);
    }
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => typeMatches(type, data))) {
      errors.push(`${at}: expected type ${types.join(' or ')}`);
      return errors;
    }
  }
  if (typeof data === 'string') {
    if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
      errors.push(`${at}: shorter than ${schema.minLength} characters`);
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(data)) {
          errors.push(`${at}: does not match pattern ${schema.pattern}`);
        }
      } catch (_) {
        errors.push(`${at}: invalid schema pattern`);
      }
    }
  }
  if (typeof data === 'number') {
    if (typeof schema.minimum === 'number' && data < schema.minimum) {
      errors.push(`${at}: below minimum ${schema.minimum}`);
    }
    if (typeof schema.maximum === 'number' && data > schema.maximum) {
      errors.push(`${at}: above maximum ${schema.maximum}`);
    }
  }
  if (Array.isArray(data)) {
    if (typeof schema.minItems === 'number' && data.length < schema.minItems) {
      errors.push(`${at}: fewer than ${schema.minItems} items`);
    }
    if (schema.items !== undefined) {
      data.forEach((item, index) => {
        validateSchema(schema.items, item, `${at}[${index}]`, errors);
      });
    }
  }
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(data, key)) {
          errors.push(`${at}: missing required property "${key}"`);
        }
      }
    }
    const props = schema.properties || {};
    for (const key of Object.keys(props)) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        validateSchema(props[key], data[key], `${at}.${key}`, errors);
      }
    }
    const extraKeys = Object.keys(data).filter(
      (key) => !Object.prototype.hasOwnProperty.call(props, key)
    );
    if (schema.additionalProperties === false && extraKeys.length > 0) {
      for (const key of extraKeys) {
        errors.push(`${at}: additional property "${key}" is not allowed`);
      }
    } else if (
      schema.additionalProperties !== undefined &&
      schema.additionalProperties !== false &&
      schema.additionalProperties !== true
    ) {
      errors.push(`${at}: unsupported additionalProperties form`);
    }
  }
  return errors;
}

function normalize(text) {
  return String(text).replace(/\\/g, '/').toLowerCase();
}

function stripToken(token) {
  let value = String(token).trim();
  value = value.replace(/^[`"'()[\]{}<>,;:]+/, '');
  value = value.replace(/[`"'()[\]{}<>,;:.]+$/, '');
  if (value.startsWith('./')) value = value.slice(2);
  return value;
}

function looksLikePath(token) {
  if (!token || token.includes('://')) return false;
  const cleaned = stripToken(token);
  if (cleaned.includes('/') && !cleaned.startsWith('-')) return true;
  const matches = cleaned.match(FILE_RE);
  return Boolean(matches) && matches[0] === cleaned;
}

function grounded(token, haystack) {
  const probe = normalize(stripToken(token));
  return probe.length > 0 && haystack.includes(probe);
}

function scopeGrounded(entry, haystack) {
  const cleaned = stripToken(entry);
  if (!cleaned) return false;
  let cut = cleaned.length;
  for (const ch of ['*', '?', '[']) {
    const pos = cleaned.indexOf(ch);
    if (pos !== -1 && pos < cut) cut = pos;
  }
  const prefix = cleaned.slice(0, cut).replace(/\/+$/, '');
  if (!prefix) return false;
  return haystack.includes(normalize(prefix));
}

function extractActionTokens(action) {
  const tokens = [];
  for (const match of action.matchAll(SLASH_PATH_RE)) tokens.push(match[1]);
  for (const match of action.matchAll(FILE_RE)) tokens.push(match[1]);
  for (const match of action.matchAll(BACKTICK_RE)) {
    const inner = match[1].trim();
    if (looksLikePath(inner)) tokens.push(inner);
  }
  return [...new Set(tokens)];
}

function lint(directive, context, raw, schema, options) {
  const opts = options || {};
  const failures = [];
  if (!directive || typeof directive !== 'object' || Array.isArray(directive)) {
    return ['directive must be a JSON object'];
  }

  if (!schema) {
    try {
      schema = loadDirectiveSchema(directive.schema_version);
    } catch (error) {
      failures.push(`directive schema: ${error.message}`);
    }
  }
  if (schema) {
    for (const error of validateSchema(schema, directive)) {
      failures.push(`schema: ${error}`);
    }
  }

  const keys = Object.keys(directive);
  if (keys[0] !== 'schema_version') {
    failures.push('schema_version must be the first field');
  }
  if (![1, 2].includes(directive.schema_version)) {
    failures.push('schema_version must be 1 or 2');
  }
  for (const field of REQUIRED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(directive, field)) {
      failures.push(`missing required field: ${field}`);
    }
  }

  const role = directive.role;
  if (!ROLE_AUTHORITY[role]) {
    failures.push(`invalid role: ${JSON.stringify(role)}`);
  } else if (directive.authority !== ROLE_AUTHORITY[role]) {
    failures.push(`authority for ${role} must be ${ROLE_AUTHORITY[role]}`);
  }
  if (!['existing', 'clean-slate'].includes(directive.mode)) {
    failures.push(`invalid mode: ${JSON.stringify(directive.mode)}`);
  }
  if (!['fast', 'standard', 'full'].includes(directive.complexity)) {
    failures.push(`invalid complexity: ${JSON.stringify(directive.complexity)}`);
  }

  const budget = directive.budget;
  if (!budget || typeof budget !== 'object' || Array.isArray(budget)) {
    failures.push('budget must be an object');
  } else {
    if (!Number.isInteger(budget.max_files_changed) || budget.max_files_changed < 0) {
      failures.push('budget.max_files_changed must be a non-negative integer');
    }
    if (budget.max_retries !== 1) {
      failures.push('budget.max_retries must be 1');
    }
  }

  let actions = directive.actions;
  if (!Array.isArray(actions) || actions.length === 0) {
    failures.push('actions must be a non-empty list');
    actions = [];
  }
  for (const action of actions) {
    if (typeof action !== 'string') {
      failures.push(`action must be a string: ${JSON.stringify(action)}`);
      continue;
    }
    const verb = action.trim().split(/\s+/)[0];
    if (!VERBS.has(verb)) {
      failures.push(`action does not start with a fixed verb: ${action}`);
    }
  }

  for (const field of [
    'scope_in',
    'scope_out',
    'constraints',
    'acceptance',
    'acceptance_commands',
    'assumptions',
  ]) {
    const value = directive[field];
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
      failures.push(`${field} must be a list of strings`);
    }
  }
  if (Array.isArray(directive.acceptance) && directive.acceptance.length === 0) {
    failures.push('acceptance must not be empty');
  }

  const haystack = normalize(
    `${JSON.stringify(context)}\n${raw}\n${JSON.stringify(opts.specDocuments || {})}`
  );

  for (const field of ['scope_in', 'scope_out']) {
    if (!Array.isArray(directive[field])) continue;
    for (const entry of directive[field]) {
      if (typeof entry !== 'string') continue;
      if (!scopeGrounded(entry, haystack)) {
        failures.push(`ungrounded ${field} entry: ${entry}`);
      }
    }
  }

  const actionTokens = [];
  for (const action of actions) {
    if (typeof action !== 'string') continue;
    for (const token of extractActionTokens(action)) actionTokens.push({ kind: 'path', token });
    for (const match of action.matchAll(RUN_ACTION_RE)) {
      actionTokens.push({ kind: 'command', token: match[1].trim() });
    }
  }
  for (const item of actionTokens) {
    if (!grounded(item.token, haystack)) {
      failures.push(`ungrounded ${item.kind} in action: ${item.token}`);
    }
  }

  if (Array.isArray(directive.acceptance_commands)) {
    for (const cmd of directive.acceptance_commands) {
      if (typeof cmd !== 'string') continue;
      if (!grounded(cmd, haystack)) {
        failures.push(`ungrounded acceptance command: ${cmd}`);
      }
    }
  }
  if (Array.isArray(directive.acceptance)) {
    for (const item of directive.acceptance) {
      if (typeof item !== 'string') continue;
      const match = RUN_ACCEPT_RE.exec(item);
      if (!match) continue;
      const cmd = match[1].trim();
      if (!grounded(cmd, haystack)) {
        failures.push(`ungrounded RUN command in acceptance: ${cmd}`);
      }
      if (
        Array.isArray(directive.acceptance_commands) &&
        !directive.acceptance_commands.includes(cmd)
      ) {
        failures.push(`RUN command missing from acceptance_commands: ${cmd}`);
      }
    }
  }

  if (directive.spec_refs !== undefined) {
    if (!Array.isArray(directive.spec_refs) || !directive.spec_refs.every((item) => typeof item === 'string')) {
      failures.push('spec_refs must be a list of JSON Pointer strings');
    } else {
      const docs = opts.specDocuments || {};
      for (const ref of directive.spec_refs) {
        const parsed = parseSpecRef(ref);
        if (!parsed) {
          failures.push(`invalid SPEC_REFS pointer: ${ref}`);
          continue;
        }
        const doc = docs[parsed.key];
        if (!doc) {
          failures.push(`SPEC_REFS pointer does not resolve (spec missing): ${ref}`);
          continue;
        }
        if (!resolvePointer(doc, parsed.pointer).found) {
          failures.push(`SPEC_REFS pointer does not resolve: ${ref}`);
        }
      }
    }
  }

  const scanTarget = { ...directive };
  delete scanTarget.raw_intent;
  const scanText = JSON.stringify(scanTarget, null, 2);
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(scanText)) {
      failures.push('possible literal credential in directive');
    }
  }

  return failures;
}

const SPEC_ALIASES = {
  ui: 'ui',
  'ui-spec': 'ui',
  flow: 'flow',
  'flow-spec': 'flow',
  data: 'data',
  'data-spec': 'data',
  analytics: 'analytics',
  'analytics-spec': 'analytics',
};

function parseSpecRef(ref) {
  const match = /^([A-Za-z0-9_.-]+)#(.*)$/.exec(String(ref || ''));
  if (!match) return null;
  const prefix = match[1].replace(/\.json$/, '');
  const key = SPEC_ALIASES[prefix];
  if (!key) return null;
  const pointer = match[2];
  if (pointer !== '' && !pointer.startsWith('/')) return null;
  return { key, pointer };
}

function resolvePointer(doc, pointer) {
  if (pointer === '') return { found: true, value: doc };
  const tokens = pointer
    .slice(1)
    .split('/')
    .map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current = doc;
  for (const token of tokens) {
    if (current === null || current === undefined) return { found: false };
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(token)) return { found: false };
      const index = Number(token);
      if (index >= current.length) return { found: false };
      current = current[index];
    } else if (typeof current === 'object') {
      if (!Object.prototype.hasOwnProperty.call(current, token)) return { found: false };
      current = current[token];
    } else {
      return { found: false };
    }
  }
  return { found: true, value: current };
}

function loadDirectiveSchema(version) {
  const file =
    version === 2 ? 'directive.schema.json' : version === 1 ? 'directive.v1.schema.json' : null;
  if (!file) {
    throw new Error(`unsupported directive schema_version: ${JSON.stringify(version)}`);
  }
  return JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'schemas', file), 'utf8'));
}

function loadSchema() {
  return loadDirectiveSchema(2);
}

function loadSpecDocuments(context, contextPath) {
  const docs = {};
  if (!context || !context.specs) return docs;
  for (const key of ['ui', 'flow', 'data', 'analytics']) {
    const entry = context.specs[key];
    if (!entry || typeof entry.path !== 'string') continue;
    const candidates = [
      context.root ? path.resolve(context.root, entry.path) : null,
      path.resolve(path.dirname(path.resolve(contextPath)), entry.path),
      path.resolve(process.cwd(), entry.path),
    ].filter(Boolean);
    const file = candidates.find((candidate) => fs.existsSync(candidate));
    if (!file) continue;
    try {
      docs[key] = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (_) {
      // Invalid spec documents stay absent; gather-context reports them.
    }
  }
  return docs;
}

function parseArgs(argv) {
  const args = { help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--directive') args.directive = argv[++i];
    else if (arg === '--context') args.context = argv[++i];
    else if (arg === '--raw') args.raw = argv[++i];
    else if (arg === '--raw-file') args.rawFile = argv[++i];
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (args.help) return args;
  if (!args.directive) throw new Error('--directive is required');
  if (!args.context) throw new Error('--context is required');
  if (args.raw !== undefined && args.rawFile !== undefined) {
    throw new Error('use either --raw or --raw-file, not both');
  }
  if (args.raw === undefined && args.rawFile === undefined) {
    throw new Error('--raw or --raw-file is required');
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
  const fail = (message) => {
    process.stdout.write(`${JSON.stringify({ pass: false, failures: [message] }, null, 2)}\n`);
    return 1;
  };
  let directive;
  let context;
  let raw;
  try {
    directive = JSON.parse(fs.readFileSync(args.directive, 'utf8'));
  } catch (error) {
    return fail(`cannot read directive JSON: ${error.message}`);
  }
  try {
    context = JSON.parse(fs.readFileSync(args.context, 'utf8'));
  } catch (error) {
    return fail(`cannot read context JSON: ${error.message}`);
  }
  try {
    raw = args.rawFile !== undefined ? fs.readFileSync(args.rawFile, 'utf8') : args.raw;
  } catch (error) {
    return fail(`cannot read raw text: ${error.message}`);
  }
  const specDocuments = loadSpecDocuments(context, args.context);
  const failures = lint(directive, context, raw, null, { specDocuments });
  process.stdout.write(
    `${JSON.stringify({ pass: failures.length === 0, failures }, null, 2)}\n`
  );
  return failures.length === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = {
  lint,
  validateSchema,
  loadDirectiveSchema,
  resolvePointer,
  parseSpecRef,
  loadSpecDocuments,
};
