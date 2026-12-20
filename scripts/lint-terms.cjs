#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HELP = `Usage: lint-terms.cjs [--root <dir>]

Check three things:
1. Banned terms from the Banned terms table in GLOSSARY.md appear nowhere else
   in scanned files.
2. Every backticked token in scanned files resolves to an existing path, skill
   folder, script name, schema property or value, glossary term, command verb,
   or a flag printed by a script --help.
3. Every Glossary term's Defined in file exists and contains the term.
Exit 0 = pass, 1 = violations, 2 = usage error.`;

const SCAN_FILES = ['README.md', 'SCOPE.md', 'AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md'];
const SCAN_DIRS = ['skills', 'docs', 'evals', 'commands', 'agents'];

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(?:md|cjs|js|mjs|ts|json|jsonl|yml|yaml|txt)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function targetFiles(root) {
  const files = [];
  for (const dir of SCAN_DIRS) walk(path.join(root, dir), files);
  for (const name of SCAN_FILES) {
    const file = path.join(root, name);
    if (fs.existsSync(file)) files.push(file);
  }
  return [...new Set(files)].sort();
}

function parseTableRows(text, heading) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const index = lines.findIndex((line) => new RegExp(`^##\\s+${heading}\\s*$`).test(line));
  if (index === -1) return [];
  const rows = [];
  for (let i = index + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells.every((cell) => /^-+$/.test(cell.replace(/:/g, '')))) continue;
    if (cells[0] === 'Term' || cells[0] === 'Verb') continue;
    rows.push(cells);
  }
  return rows;
}

function loadGlossary(root) {
  const file = path.join(root, 'GLOSSARY.md');
  const failures = [];
  if (!fs.existsSync(file)) {
    return { failures: ['GLOSSARY.md is missing'], terms: new Map(), verbs: new Set(), banned: [] };
  }
  const text = fs.readFileSync(file, 'utf8');
  const terms = new Map();
  const verbs = new Set();
  const banned = [];
  for (const cells of parseTableRows(text, 'Terms')) {
    const term = cells[0];
    const definedIn = cells[2];
    if (!term || !definedIn) {
      failures.push(`glossary: malformed Terms row: ${cells.join(' | ')}`);
      continue;
    }
    terms.set(term, definedIn);
    const target = path.join(root, definedIn);
    if (!fs.existsSync(target)) {
      failures.push(`glossary: Defined in file missing for "${term}": ${definedIn}`);
    } else if (!fs.readFileSync(target, 'utf8').includes(term)) {
      failures.push(`glossary: Defined in file does not contain "${term}": ${definedIn}`);
    }
  }
  for (const cells of parseTableRows(text, 'Command verbs')) {
    if (cells[0]) verbs.add(cells[0]);
  }
  if (!/^##\s+Banned terms\s*$/m.test(text)) failures.push('glossary: missing Banned terms section');
  for (const cells of parseTableRows(text, 'Banned terms')) {
    for (const raw of String(cells[0] || '').split(',')) {
      const term = raw.trim();
      if (term) banned.push(term);
    }
  }
  return { failures, terms, verbs, banned };
}

function termRegex(term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const start = /^[A-Za-z0-9]/.test(term) ? '\\b' : '';
  const end = /[A-Za-z0-9]$/.test(term) ? '\\b' : '';
  return new RegExp(`${start}${escaped}${end}`, 'gi');
}

function bannedScan(root, glossary) {
  const failures = [];
  const patterns = glossary.banned.map((term) => ({ term, re: termRegex(term) }));
  for (const file of targetFiles(root)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const { term, re } of patterns) {
        re.lastIndex = 0;
        if (re.test(line)) failures.push(`${rel}:${index + 1}: banned term "${term}"`);
      }
    });
  }
  return failures;
}

function repoPaths(root) {
  const paths = [];
  const skip = new Set(['.git', 'node_modules', '.forge-kit']);
  (function walkRepo(dir, rel = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (skip.has(entry.name) || (rel === '' && entry.name === 'references')) continue;
      if (entry.isDirectory()) {
        paths.push(`${r}/`);
        walkRepo(path.join(dir, entry.name), r);
      } else {
        paths.push(r);
      }
    }
  })(root);
  return paths;
}

function schemaInfo(root) {
  const props = new Set();
  const values = new Set();
  const collect = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(collect);
      return;
    }
    if (
      Object.prototype.hasOwnProperty.call(node, 'const') &&
      ['string', 'number', 'boolean'].includes(typeof node.const)
    ) {
      values.add(String(node.const));
    }
    if (Array.isArray(node.enum)) {
      for (const value of node.enum) {
        if (['string', 'number', 'boolean'].includes(typeof value)) values.add(String(value));
      }
    }
    if (node.properties && typeof node.properties === 'object') {
      for (const key of Object.keys(node.properties)) {
        props.add(key);
        collect(node.properties[key]);
      }
    }
    for (const key of Object.keys(node)) {
      if (key === 'properties') continue;
      collect(node[key]);
    }
  };
  const schemaFiles = [];
  (function walkSchemas(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkSchemas(full);
      else if (entry.name.endsWith('.schema.json')) schemaFiles.push(full);
    }
  })(root);
  for (const file of schemaFiles) {
    try {
      collect(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (_) {
      // Schema validity is checked elsewhere.
    }
  }
  return { props, values };
}

function scriptFlags(root) {
  const flags = new Set();
  const scripts = [];
  const walkScripts = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkScripts(full);
      else if (entry.name.endsWith('.cjs')) scripts.push(full);
    }
  };
  for (const dir of ['scripts', 'skills', 'hooks']) walkScripts(path.join(root, dir));
  for (const script of scripts) {
    const result = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8', cwd: root });
    if (result.status !== 0) continue;
    for (const match of String(result.stdout || '').matchAll(/--[a-z][a-z0-9-]*/g)) flags.add(match[0]);
  }
  return flags;
}

function scriptsAndSkills(root) {
  const scripts = new Set();
  const skills = new Set();
  const skillsDir = path.join(root, 'skills');
  if (fs.existsSync(skillsDir)) {
    for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      skills.add(entry.name);
      const walkScripts = (dir) => {
        if (!fs.existsSync(dir)) return;
        for (const child of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, child.name);
          if (child.isDirectory()) walkScripts(full);
          else if (child.name.endsWith('.cjs')) scripts.add(child.name);
        }
      };
      walkScripts(path.join(skillsDir, entry.name, 'scripts'));
    }
  }
  for (const dir of ['scripts', 'hooks']) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) continue;
    for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.cjs')) scripts.add(entry.name);
    }
  }
  return { scripts, skills };
}

function createResolver(root, file, glossary, context) {
  const fileDir = path.dirname(file);
  const knownBinaries = /^(?:node|npm|npx|git|python|pip)\b/;

  function globMatch(pattern) {
    let source = '';
    for (const ch of pattern) {
      if (ch === '*') source += '[^/]*';
      else if ('\\^$.|+?()[]{}'.includes(ch)) source += `\\${ch}`;
      else source += ch;
    }
    source = source.replace(/<[^>]*>/g, '[^/]+');
    const re = new RegExp(`(^|/)${source}$`);
    return context.repoPaths.some((entry) => re.test(entry.replace(/\/$/, '')));
  }

  function existsPath(raw) {
    const variants = new Set();
    let candidate = raw.trim().replace(/^["']|["']$/g, '');
    if (candidate.endsWith('/')) candidate = candidate.slice(0, -1);
    if (candidate.startsWith('./')) candidate = candidate.slice(2);
    variants.add(candidate);
    if (candidate.includes('<')) {
      const stripped = candidate.replace(/<[^>]*>/g, '').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
      if (stripped) variants.add(stripped);
      const prefix = candidate.split('<')[0].replace(/\/+$/, '');
      if (prefix) variants.add(prefix);
    }
    for (const variant of variants) {
      if (!variant) continue;
      if (!variant.includes('<')) {
        const candidates = [path.join(root, variant), path.join(fileDir, variant)];
        if (variant.startsWith('../')) {
          candidates.push(path.join(root, 'skills', variant.replace(/^(\.\.\/)+/, '')));
        }
        for (const target of candidates) if (fs.existsSync(target)) return true;
      }
      const normalized = variant.replace(/^\.\.\//, '').replace(/\/+$/, '');
      if (globMatch(normalized)) return true;
    }
    return false;
  }

  function isCommandInvocation(token) {
    const trimmed = token.trim();
    if (/^\/forge-kit:[a-z-]+(?:\s|$)/.test(trimmed)) {
      return context.skills.has(trimmed.slice('/forge-kit:'.length).split(/\s+/)[0]);
    }
    if (/^\/forge-kit:<skill>(?:\s|$)/.test(trimmed)) return true;
    if (/^\/[a-z][a-z0-9-]*(?:\s|$)/.test(trimmed)) {
      return context.skills.has(trimmed.slice(1).split(/\s+/)[0]);
    }
    return false;
  }

  function isKnownFlag(token) {
    const trimmed = token.trim();
    if (context.flags.has(trimmed)) return true;
    const first = trimmed.split(/\s+/)[0];
    return /^--[a-z]/.test(first) && context.flags.has(first);
  }

  function isScriptMention(token) {
    for (const script of context.scripts) {
      if (token === script || token.includes(script)) return true;
    }
    return false;
  }

  function isCommandLine(token) {
    const trimmed = token.trim();
    if (!knownBinaries.test(trimmed)) return false;
    if (isScriptMention(trimmed)) return true;
    const words = trimmed.split(/\s+/);
    if (['git', 'npm', 'npx'].includes(words[0])) return true;
    return words.some((word) => word.startsWith('--') && context.flags.has(word.split('=')[0]));
  }

  function resolves(token) {
    const raw = token.trim();
    if (!raw) return true;
    if (glossary.terms.has(raw)) return true;
    const lower = raw.toLowerCase();
    for (const term of glossary.terms.keys()) {
      if (term.toLowerCase() === lower) return true;
    }
    if (glossary.verbs.has(raw)) return true;
    if (context.skills.has(raw) || context.scripts.has(raw)) return true;
    if (context.schemaProps.has(raw) || context.schemaValues.has(raw)) return true;
    if (/^(?:null|true|false|\[\]|\{\})$/.test(raw)) return true;
    if (context.flags.has(raw)) return true;
    if (isCommandInvocation(raw) || isKnownFlag(raw) || isCommandLine(raw) || isScriptMention(raw)) {
      return true;
    }
    const commandMatch = raw.match(/\/forge-kit:([a-z-]+)/);
    if (commandMatch && context.skills.has(commandMatch[1])) return true;
    const firstWord = raw.split(/\s+/)[0];
    if (glossary.verbs.has(firstWord) && raw !== firstWord) return true;
    if (raw === '<spec>#<pointer>') return true;
    if (/^E\d{2}$/.test(raw) && context.taskIds.has(raw)) return true;
    const dotParts = raw.replace(/\[\]$/, '').split('.');
    if (
      dotParts.length > 1 &&
      dotParts.every((part) => context.schemaProps.has(part) || glossary.terms.has(part))
    ) {
      return true;
    }
    if (/^(?:BLOCKED|REJECTED):/.test(raw) && glossary.terms.has(raw.split(':')[0])) return true;
    if (/^\/\/raw(?:\s|$)/.test(raw)) return true;
    if (/^(?:ui|flow|data|analytics)(?:-spec)?(?:\.json)?#\//.test(raw)) return true;
    const colon = raw.indexOf(': ');
    if (colon > 0) {
      const field = raw.slice(0, colon);
      if (context.schemaProps.has(field) || glossary.terms.has(field) || /^[A-Z]+$/.test(field)) {
        return true;
      }
    }
    if (existsPath(raw)) return true;
    return false;
  }

  return { resolves };
}

function backtickScan(root, glossary) {
  const failures = [];
  const info = schemaInfo(root);
  const flags = scriptFlags(root);
  const { scripts, skills } = scriptsAndSkills(root);
  const taskIds = new Set();
  const tasksFile = path.join(root, 'evals', 'tasks.jsonl');
  if (fs.existsSync(tasksFile)) {
    for (const line of fs.readFileSync(tasksFile, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        taskIds.add(JSON.parse(line).id);
      } catch (_) {
        // Ignore malformed fixture rows here.
      }
    }
  }
  const context = {
    schemaProps: info.props,
    schemaValues: info.values,
    flags,
    scripts,
    skills,
    repoPaths: repoPaths(root),
    taskIds,
  };
  for (const file of targetFiles(root)) {
    if (!file.endsWith('.md')) continue;
    const rel = path.relative(root, file).split(path.sep).join('/');
    if (rel === 'GLOSSARY.md') continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    let inFence = false;
    const resolver = createResolver(root, file, glossary, context);
    lines.forEach((line, index) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return;
      }
      if (inFence) return;
      const re = /`([^`\n]+)`/g;
      let match;
      while ((match = re.exec(line)) !== null) {
        const token = match[1].trim();
        if (!resolver.resolves(token)) {
          failures.push(`${rel}:${index + 1}: unresolved backticked token \`${token}\``);
        }
      }
    });
  }
  return failures;
}

function lint(root) {
  const glossary = loadGlossary(root);
  const failures = [...glossary.failures];
  failures.push(...bannedScan(root, glossary));
  failures.push(...backtickScan(root, glossary));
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
  const failures = lint(root);
  for (const failure of failures) process.stdout.write(`FAIL ${failure}\n`);
  process.stdout.write(
    failures.length === 0 ? 'lint-terms: OK\n' : `lint-terms: ${failures.length} failure(s)\n`
  );
  return failures.length === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { lint, loadGlossary };
