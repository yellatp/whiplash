#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HELP = `Usage: check-scope.cjs [--root <dir>]

Check project scope:
1. SCOPE.md has the headings In scope, Out of scope and Changing this file.
2. Every bullet has a Reason:.
3. Every backticked name in In scope resolves to a real skill, script, schema or path.
4. Every folder under skills/ and every file under skills/*/scripts/ is named in In scope.
5. SCOPE.md passes lint-terms.cjs.
6. The SHA-256 of SCOPE.md equals the scope_sha256 of the last row in docs/scope-log.md.
Exit 0 = pass, 1 = violations, 2 = usage error.`;

function section(text, heading) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => new RegExp(`^##\\s+${heading}\\s*$`).test(line));
  if (start === -1) return null;
  const out = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^##\\s+/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}

function collectFiles(root, dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(root, full, out);
    else if (entry.name.endsWith('.schema.json')) out.push(full);
  }
  return out;
}

function scopeCheck(root) {
  const failures = [];
  const scopePath = path.join(root, 'SCOPE.md');
  if (!fs.existsSync(scopePath)) return ['SCOPE.md is missing'];
  const text = fs.readFileSync(scopePath, 'utf8');

  for (const heading of ['In scope', 'Out of scope', 'Changing this file']) {
    if (section(text, heading) === null) failures.push(`SCOPE.md missing heading: ${heading}`);
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  lines.forEach((line, index) => {
    if (/^\s*-\s+/.test(line) && !line.includes('Reason:')) {
      failures.push(`SCOPE.md:${index + 1}: bullet missing Reason:`);
    }
  });

  const inScope = section(text, 'In scope') || '';
  let project = {};
  try {
    project = JSON.parse(fs.readFileSync(path.join(root, 'project.json'), 'utf8'));
  } catch (_) {
    project = {};
  }
  const stateDir = (project.state_dir || '.whiplash').replace(/\/+$/, '');
  const specsDir = (project.specs_dir || '.whiplash/specs').replace(/\/+$/, '');
  const skillsDir = path.join(root, 'skills');
  const skillNames = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    : [];
  const roleNames = new Set();
  for (const skill of skillNames) {
    const rolesDir = path.join(skillsDir, skill, 'roles');
    if (!fs.existsSync(rolesDir)) continue;
    for (const name of fs.readdirSync(rolesDir)) {
      if (name.endsWith('.md')) roleNames.add(name.replace(/\.md$/, ''));
    }
  }
  const scriptNames = new Set();
  const walkScripts = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkScripts(full);
      else if (entry.name.endsWith('.cjs')) scriptNames.add(entry.name);
    }
  };
  for (const dir of ['scripts', 'hooks']) walkScripts(path.join(root, dir));
  for (const skill of skillNames) walkScripts(path.join(skillsDir, skill, 'scripts'));

  const schemaTexts = collectFiles(root, root).map((file) => fs.readFileSync(file, 'utf8'));
  const schemaTerms = new Set();
  for (const schemaText of schemaTexts) {
    try {
      const schema = JSON.parse(schemaText);
      const collect = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(collect); return; }
        if (node.properties && typeof node.properties === 'object') {
          for (const key of Object.keys(node.properties)) { schemaTerms.add(key); collect(node.properties[key]); }
        }
        for (const key of Object.keys(node)) {
          if (key !== 'properties') collect(node[key]);
        }
      };
      collect(schema);
    } catch (_) {
      // Fall back to plain text term search below.
    }
  }
  const glossaryTerms = new Set();
  const glossaryPath = path.join(root, 'GLOSSARY.md');
  if (fs.existsSync(glossaryPath)) {
    for (const line of fs.readFileSync(glossaryPath, 'utf8').split(/\r?\n/)) {
      const m = /^\|\s*([^|]+?)\s*\|/.exec(line.trim());
      if (m && m[1] !== 'Term' && m[1] !== 'Verb' && !/^-+:?$/.test(m[1])) glossaryTerms.add(m[1]);
    }
  }
  function resolvesName(token) {
    const raw = token.trim();
    if (!raw) return true;
    if (glossaryTerms.has(raw)) return true;
    let clean = raw.replace(/\/+$/, '');
    while (clean.startsWith('./')) clean = clean.slice(2);
    if (clean === specsDir || clean === stateDir) return true;
    if (skillNames.includes(clean) || roleNames.has(clean) || scriptNames.has(clean)) return true;
    if (schemaTerms.has(clean)) return true;
    if (schemaTexts.some((schemaText) => schemaText.includes(raw))) return true;
    const candidates = [path.join(root, clean), path.join(root, raw)];
    if (candidates.some((candidate) => fs.existsSync(candidate))) return true;
    if (raw.startsWith('scripts/') && scriptNames.has(path.basename(clean))) return true;
    return false;
  }
  const re = /`([^`\n]+)`/g;
  let match;
  while ((match = re.exec(inScope)) !== null) {
    if (!resolvesName(match[1])) {
      failures.push(`SCOPE.md In scope name does not resolve: ${match[1]}`);
    }
  }

  for (const skill of skillNames) {
    if (!new RegExp(`(^|[^a-z0-9-])${skill}([^a-z0-9-]|$)`, 'i').test(inScope)) {
      failures.push(`scope creep: skills/${skill} is not named in SCOPE.md In scope`);
    }
    const scriptsDir = path.join(skillsDir, skill, 'scripts');
    if (!fs.existsSync(scriptsDir)) continue;
    for (const file of fs.readdirSync(scriptsDir)) {
      if (!file.endsWith('.cjs')) continue;
      if (!inScope.includes(file)) {
        failures.push(`scope creep: skills/${skill}/scripts/${file} is not named in SCOPE.md In scope`);
      }
    }
  }

  const lintTerms = path.join(root, 'scripts', 'lint-terms.cjs');
  if (fs.existsSync(lintTerms)) {
    const result = spawnSync(process.execPath, [lintTerms, '--root', root], { encoding: 'utf8' });
    if (result.status !== 0) failures.push('SCOPE.md fails lint-terms.cjs');
  }

  const hash = crypto.createHash('sha256').update(fs.readFileSync(scopePath)).digest('hex');
  const logPath = path.join(root, 'docs', 'scope-log.md');
  let loggedHash = null;
  if (!fs.existsSync(logPath)) {
    failures.push('docs/scope-log.md is missing');
  } else {
    const rows = fs
      .readFileSync(logPath, 'utf8')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('|'))
      .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
      .filter((cells) => cells.length === 5 && !/^[-:]+$/.test(cells[0]) && cells[0] !== 'Date');
    if (rows.length > 0) loggedHash = rows[rows.length - 1][4];
  }
  if (loggedHash !== hash) {
    failures.push('BLOCKED: SCOPE.md changed without a recorded approval.');
  }
  return failures;
}

function main() {
  const argv = process.argv.slice(2);
  let root = path.resolve(__dirname, '..');
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      process.stdout.write(`${HELP}\n`);
      return 0;
    }
    if (arg === '--root') {
      i += 1;
      if (i >= argv.length) {
        process.stderr.write('--root requires a directory\n');
        return 2;
      }
      root = path.resolve(argv[i]);
    } else {
      process.stderr.write(`unexpected argument: ${arg}\n`);
      return 2;
    }
  }
  const failures = scopeCheck(root);
  for (const failure of failures) process.stdout.write(`FAIL ${failure}\n`);
  process.stdout.write(failures.length === 0 ? 'check-scope: OK\n' : `check-scope: ${failures.length} failure(s)\n`);
  return failures.length === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { scopeCheck };
