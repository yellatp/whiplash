#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: validate-skills.cjs [--root <dir>]

Validate every skills/*/SKILL.md: frontmatter (name, description with when to
use and when not), name matches folder, line limit <=150, required anatomy
sections in order, and relative links. Also checks roles, schemas, manifests
and that shipped files never reference the root ./references/ clones.
Exit 0 = pass, 1 = errors.`;

const REQUIRED_SECTIONS = [
  ['Overview', /^overview\b/i],
  ['When to use', /^when to use\b/i],
  ['Process', /^process\b/i],
  ['Hard rules', /^hard rules\b/i],
  ['Rationalizations', /^rationalizations\b/i],
  ['Red flags', /^red flags\b/i],
  ['Verification', /^verification\b/i],
];

const CLONE_NAMES = [
  'cue-skills',
  'prompt-preflight',
  'prompt-forge',
  'prompt-improver',
  'specd',
  'specdd',
  'spec-kit',
  'claude-prompts-mcp',
  'pi-subagents',
  'agents-concerto',
  'agent-skills',
  'superpowers',
  'mattpocock-skills',
  'cloudflare-security-audit',
  'anthropics-skills',
];

const SHIPPED_DIRS = [
  'skills',
  'agents',
  'commands',
  'hooks',
  '.claude-plugin',
  '.codex-plugin',
  '.pi',
];

function parseFrontmatter(text) {
  const errors = [];
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0] !== '---') {
    return { data: null, body: text, errors: ['missing opening frontmatter delimiter'] };
  }
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === '---') {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { data: null, body: text, errors: ['missing closing frontmatter delimiter'] };
  }
  const data = {};
  for (let i = 1; i < end; i += 1) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!match) {
      errors.push(`unparseable frontmatter line ${i + 1}: ${line}`);
      continue;
    }
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    data[match[1]] = value;
  }
  return { data, body: lines.slice(end + 1).join('\n'), errors };
}

function headings(body) {
  const result = [];
  let inFence = false;
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  lines.forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const match = /^##\s+(.+?)\s*$/.exec(line);
    if (match) result.push({ title: match[1], index, line: index + 1 });
  });
  return result;
}

function validateSkill(skillDir, dirName) {
  const errors = [];
  const file = path.join(skillDir, 'SKILL.md');
  const text = fs.readFileSync(file, 'utf8');
  const lineCount = text.replace(/\r\n/g, '\n').split('\n').length;
  if (lineCount > 150) errors.push(`SKILL.md has ${lineCount} lines (max 150)`);

  const parsed = parseFrontmatter(text);
  errors.push(...parsed.errors);
  const data = parsed.data || {};
  if (!data.name) errors.push('frontmatter missing name');
  if (!data.description) errors.push('frontmatter missing description');
  if (data.name && data.name !== dirName) {
    errors.push(`frontmatter name "${data.name}" does not match folder "${dirName}"`);
  }
  if (data.name && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.name)) {
    errors.push(`name "${data.name}" must be lowercase kebab-case`);
  }
  if (data.name && data.name.length > 64) errors.push('name exceeds 64 characters');
  if (data.description) {
    if (data.description.length > 1024) errors.push('description exceeds 1024 characters');
    if (/[<>]/.test(data.description)) errors.push('description contains angle brackets');
    if (!/\bUse (?:when|for)\b/i.test(data.description)) {
      errors.push('description must state when to use the skill');
    }
    if (!/\b(?:Do not use|Not for)\b/i.test(data.description)) {
      errors.push('description must state when not to use the skill');
    }
  }

  const found = headings(parsed.body);
  let previous = -1;
  for (const [label, matcher] of REQUIRED_SECTIONS) {
    const heading = found.find((item) => matcher.test(item.title));
    if (!heading) {
      errors.push(`missing anatomy section: ${label}`);
      continue;
    }
    if (heading.index <= previous) {
      errors.push(`anatomy section out of order: ${label}`);
    }
    previous = Math.max(previous, heading.index);
  }

  const linkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match;
  while ((match = linkRe.exec(parsed.body)) !== null) {
    let target = match[1];
    if (/^(?:https?:|mailto:|#)/i.test(target)) continue;
    target = target.split('#')[0];
    if (!target) continue;
    const resolved = path.resolve(skillDir, target);
    if (!fs.existsSync(resolved)) {
      errors.push(`broken relative link: ${match[1]}`);
    }
  }
  return errors;
}

function walkFiles(dir) {
  const files = [];
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      files.push(...walkFiles(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

function validateNoReferenceUse(root) {
  const errors = [];
  for (const dirName of SHIPPED_DIRS) {
    for (const file of walkFiles(path.join(root, dirName))) {
      const rel = path.relative(root, file).split(path.sep).join('/');
      const text = fs.readFileSync(file, 'utf8');
      for (const clone of CLONE_NAMES) {
        if (text.includes(clone)) {
          errors.push(`${rel}: mentions reference clone "${clone}"`);
        }
      }
      if (/\.(?:cjs|js|mjs|ts)$/.test(file)) {
        if (/['"`](?:\.{0,2}\/)?references\//.test(text)) {
          errors.push(`${rel}: imports or executes from references/`);
        }
        if (/\brequire\s*\(\s*['"][^'"]*references\//.test(text)) {
          errors.push(`${rel}: requires a path under references/`);
        }
      }
    }
  }
  return errors;
}

function validateCoreExtras(root) {
  const errors = [];
  const core = path.join(root, 'skills', 'compile-directive');
  if (!fs.existsSync(core)) return errors;
  for (const role of ['investigator.md', 'builder.md', 'qa.md']) {
    const rolePath = path.join(core, 'roles', role);
    if (!fs.existsSync(rolePath)) {
      errors.push(`skills/compile-directive/roles/${role}: missing`);
      continue;
    }
    const roleText = fs.readFileSync(rolePath, 'utf8');
    if (!/^AUTHORITY:\s*(read_only|scoped_write|test_only)\s*$/m.test(roleText)) {
      errors.push(`skills/compile-directive/roles/${role}: missing AUTHORITY line`);
    }
  }
  for (const [schemaName, expected] of [
    ['directive.schema.json', 2],
    ['directive.v1.schema.json', 1],
    ['report.schema.json', 1],
  ]) {
    const schemaPath = path.join(core, 'schemas', schemaName);
    if (!fs.existsSync(schemaPath)) {
      errors.push(`skills/compile-directive/schemas/${schemaName}: missing`);
      continue;
    }
    try {
      const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
      const version = schema.properties && schema.properties.schema_version;
      if (!version || version.const !== expected) {
        errors.push(
          `skills/compile-directive/schemas/${schemaName}: schema_version const is not ${expected}`
        );
      }
    } catch (error) {
      errors.push(`skills/compile-directive/schemas/${schemaName}: invalid JSON (${error.message})`);
    }
  }
  return errors;
}

function validateManifests(root) {
  const errors = [];
  const readJson = (rel) => {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      errors.push(`${rel}: invalid JSON (${error.message})`);
      return null;
    }
  };
  const requireFields = (rel, data, fields) => {
    if (!data) return;
    for (const field of fields) {
      if (data[field] === undefined || data[field] === null || data[field] === '') {
        errors.push(`${rel}: missing ${field}`);
      }
    }
  };

  const pkg = readJson('package.json');
  requireFields('package.json', pkg, ['name', 'version', 'description']);
  if (pkg && pkg.pi) {
    if (!Array.isArray(pkg.pi.skills) || pkg.pi.skills.length === 0) {
      errors.push('package.json: pi.skills must be a non-empty array');
    }
    if (!Array.isArray(pkg.pi.extensions) || pkg.pi.extensions.length === 0) {
      errors.push('package.json: pi.extensions must be a non-empty array');
    } else {
      for (const ext of pkg.pi.extensions) {
        if (!fs.existsSync(path.join(root, ext))) {
          errors.push(`package.json: pi extension path missing: ${ext}`);
        }
      }
    }
  }

  if (pkg) {
    for (const required of [
      '.claude-plugin/plugin.json',
      '.claude-plugin/marketplace.json',
      '.codex-plugin/plugin.json',
    ]) {
      if (!fs.existsSync(path.join(root, required))) {
        errors.push(`${required}: missing`);
      }
    }
  }

  const plugin = readJson('.claude-plugin/plugin.json');
  requireFields('.claude-plugin/plugin.json', plugin, ['name', 'version', 'description', 'skills']);
  const marketplace = readJson('.claude-plugin/marketplace.json');
  requireFields('.claude-plugin/marketplace.json', marketplace, ['name', 'owner', 'plugins']);
  if (marketplace && Array.isArray(marketplace.plugins)) {
    for (const [index, entry] of marketplace.plugins.entries()) {
      if (!entry.name || !entry.source) {
        errors.push(`.claude-plugin/marketplace.json: plugins[${index}] needs name and source`);
      }
    }
  }
  const codex = readJson('.codex-plugin/plugin.json');
  requireFields('.codex-plugin/plugin.json', codex, ['name', 'version', 'description', 'skills']);
  return errors;
}

function validate(root) {
  const errors = [];
  const skillsDir = path.join(root, 'skills');
  const skillDirs = fs.existsSync(skillsDir)
    ? fs
        .readdirSync(skillsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
        .map((entry) => entry.name)
        .sort()
    : [];
  if (skillDirs.length === 0) errors.push('no skills found under skills/');

  const results = [];
  for (const dirName of skillDirs) {
    const skillDir = path.join(skillsDir, dirName);
    if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) {
      errors.push(`skills/${dirName}: missing SKILL.md`);
      continue;
    }
    const skillErrors = validateSkill(skillDir, dirName);
    results.push({ dirName, errors: skillErrors });
    for (const skillError of skillErrors) {
      errors.push(`skills/${dirName}: ${skillError}`);
    }
  }

  errors.push(...validateCoreExtras(root));
  errors.push(...validateNoReferenceUse(root));
  errors.push(...validateManifests(root));
  return { errors, results };
}

function parseArgs(argv) {
  const args = { help: false, root: path.resolve(__dirname, '..') };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--root') {
      i += 1;
      if (i >= argv.length) throw new Error('--root requires a directory');
      args.root = path.resolve(argv[i]);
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
  const { errors, results } = validate(args.root);
  for (const result of results) {
    if (result.errors.length === 0) {
      process.stdout.write(`OK skills/${result.dirName}/SKILL.md\n`);
    }
  }
  for (const error of errors) process.stdout.write(`ERROR ${error}\n`);
  process.stdout.write(
    errors.length === 0 ? 'validate-skills: OK\n' : `validate-skills: ${errors.length} error(s)\n`
  );
  return errors.length === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { validate, parseFrontmatter };
