#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: lint-tone.cjs [paths...]

Scan skill files for banned hedges, capitalized emphasis words, insult patterns
and more than 7 occurrences of "must" per file. With no paths, scans
skills/**/*.md, agents/*.md and commands/*.md under the repository root.
Exit 0 = pass, 1 = violations.`;

const HEDGES = [
  ['hedge', /\bmaybe\b/i],
  ['hedge', /\btry(?:ing)? to\b/i],
  ['hedge', /\btry and\b/i],
  ['hedge', /\bconsider(?:ing)?\b/i],
  ['hedge', /\bif possible\b/i],
  ['hedge', /\bshould probably\b/i],
  ['hedge', /\bfeel free\b/i],
  ['hedge', /\bcould you\b/i],
  ['hedge', /\bif you have time\b/i],
  ['hedge', /\bwhen you get a chance\b/i],
  ['hedge', /\bwould you mind\b/i],
  ['hedge', /\bperhaps\b/i],
  ['hedge', /\bhopefully\b/i],
  ['hedge', /\bmight want to\b/i],
  ['hedge', /\bprobably\b/i],
];

const ALL_CAPS_EMPHASIS =
  /\b(?:NEVER|ALWAYS|CRITICAL|IMPORTANT|MANDATORY|ABSOLUTELY|EXTREMELY|MUST NOT|MUST)\b/;

const INSULT_PATTERNS = [
  ['insult', /\b(?:idiot|stupid|moron|dumb|useless|pathetic|incompetent|worthless)\b/i],
  ['insult', /\bshut up\b/i],
  ['insult', /\bscrew (?:it up|you|this up)\b/i],
  ['insult', /\bdon'?t screw\b/i],
  ['insult', /\bor else\b/i],
  ['insult', /\byou failed\b/i],
  ['insult', /\bhow hard is it\b/i],
];

const MUST_RE = /\bmust(?:\s+not)?\b/gi;
const MAX_MUST = 7;
const MAX_HARD_RULES = 7;

const REFUSAL_FORMATS = [
  /^BLOCKED: MISSING .+\. Supply .+ and re-run\.$/,
  /^BLOCKED: CONFLICT .+ vs .+\. Confirm which governs\.$/,
  /^BLOCKED: OUT OF SCOPE .+\. Propose a scope amendment or drop the change\.$/,
  /^BLOCKED: PENDING SCOPE AMENDMENT .+\. Approve or reject it\.$/,
  /^REJECTED: illegal transition .+ -> .+\.$/,
  /^BLOCKED: SCOPE\.md changed without a recorded approval\.$/,
];

function loadGlossaryVerbs(root) {
  const file = path.join(root, 'GLOSSARY.md');
  const verbs = new Set();
  if (!fs.existsSync(file)) return verbs;
  const lines = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  let inVerbs = false;
  for (const line of lines) {
    if (/^##\s+Command verbs\s*$/.test(line)) {
      inVerbs = true;
      continue;
    }
    if (inVerbs && /^##\s+/.test(line)) break;
    if (!inVerbs) continue;
    const match = /^\|\s*([A-Z][A-Z0-9]*)\s*\|/.exec(line.trim());
    if (match) verbs.add(match[1]);
  }
  return verbs;
}

function lineNumberAt(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

function collectTargets(args, root) {
  if (args.length === 0) {
    const targets = [];
    const walk = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.md')) targets.push(full);
      }
    };
    walk(path.join(root, 'skills'));
    for (const dirName of ['agents', 'commands']) {
      const dir = path.join(root, dirName);
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        if (name.endsWith('.md')) targets.push(path.join(dir, name));
      }
    }
    return targets.sort();
  }
  const targets = [];
  for (const arg of args) {
    const full = path.resolve(process.cwd(), arg);
    if (!fs.existsSync(full)) {
      throw new Error(`path not found: ${arg}`);
    }
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const child = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(child);
          else if (entry.name.endsWith('.md')) targets.push(child);
        }
      };
      walk(full);
    } else {
      targets.push(full);
    }
  }
  return targets.sort();
}

function lintText(text, verbs) {
  const violations = [];
  const verbSet = verbs instanceof Set ? verbs : new Set(verbs || []);
  const lines = text.split(/\r?\n/);
  for (const [kind, pattern] of [...HEDGES, ...INSULT_PATTERNS]) {
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    const regex = new RegExp(pattern.source, flags);
    let match;
    while ((match = regex.exec(text)) !== null) {
      const line = lineNumberAt(text, match.index);
      violations.push({
        kind,
        rule: pattern.source,
        line,
        match: match[0],
        snippet: (lines[line - 1] || '').trim().slice(0, 160),
      });
      if (match[0].length === 0) regex.lastIndex += 1;
    }
  }
  const capsRegex = new RegExp(ALL_CAPS_EMPHASIS.source, 'g');
  let caps;
  while ((caps = capsRegex.exec(text)) !== null) {
    const line = lineNumberAt(text, caps.index);
    violations.push({
      kind: 'shouting',
      rule: ALL_CAPS_EMPHASIS.source,
      line,
      match: caps[0],
      snippet: (lines[line - 1] || '').trim().slice(0, 160),
    });
  }
  const processStart = lines.findIndex((line) => /^##\s+Process\b/.test(line));
  if (processStart >= 0) {
    for (let i = processStart + 1; i < lines.length; i += 1) {
      if (/^##\s+/.test(lines[i])) break;
      const match = /^\s*\d+\.\s+(.+)$/.exec(lines[i]);
      if (!match) continue;
      const first = match[1].trim().split(/\s+/)[0].replace(/[.,;:].*$/, '');
      if (!/^[A-Z][A-Z0-9]*$/.test(first) || (verbSet.size > 0 && !verbSet.has(first))) {
        violations.push({
          kind: 'process-verb',
          rule: 'process step must start with a capitalized glossary command verb',
          line: i + 1,
          match: first,
          snippet: lines[i].trim().slice(0, 160),
        });
      }
    }
  }
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^##\s+(?:Hard rules|Rules)\s*$/i.test(lines[i])) continue;
    let count = 0;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (/^##\s+/.test(lines[j])) break;
      if (/^-\s+/.test(lines[j])) count += 1;
    }
    if (count > MAX_HARD_RULES) {
      violations.push({
        kind: 'too-many-hard-rules',
        rule: 'max ' + MAX_HARD_RULES + ' hard rules per file',
        line: i + 1,
        match: count + ' hard rules',
        snippet: lines[i].trim(),
      });
    }
  }
  const refusalRegex = /(?:BLOCKED|REJECTED): [^\n`]*/g;
  let refusal;
  while ((refusal = refusalRegex.exec(text)) !== null) {
    const value = refusal[0].trim();
    if (!REFUSAL_FORMATS.some((format) => format.test(value))) {
      const line = lineNumberAt(text, refusal.index);
      violations.push({
        kind: 'refusal-format',
        rule: 'refusal must match one of the documented formats',
        line,
        match: value.slice(0, 120),
        snippet: (lines[line - 1] || '').trim().slice(0, 160),
      });
    }
  }
  const mustMatches = text.match(MUST_RE) || [];
  if (mustMatches.length > MAX_MUST) {
    violations.push({
      kind: 'too-many-must',
      rule: `max ${MAX_MUST} per file`,
      line: 0,
      match: `${mustMatches.length} occurrences of "must"`,
      snippet: '',
    });
  }
  return { violations, mustCount: mustMatches.length };
}

function lintFiles(files, verbs) {
  const results = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const { violations, mustCount } = lintText(text, verbs);
    results.push({ file, violations, mustCount });
  }
  return results;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const root = path.resolve(__dirname, '..');
  let files;
  try {
    files = collectTargets(argv, root);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  if (files.length === 0) {
    process.stderr.write('no markdown files found\n');
    return 2;
  }
  const results = lintFiles(files, loadGlossaryVerbs(root));
  let failures = 0;
  for (const result of results) {
    const rel = path.relative(root, result.file) || result.file;
    if (result.violations.length === 0) {
      process.stdout.write(`OK ${rel} (must: ${result.mustCount}/${MAX_MUST})\n`);
      continue;
    }
    failures += 1;
    process.stdout.write(`FAIL ${rel}\n`);
    for (const violation of result.violations) {
      const where = violation.line > 0 ? `:${violation.line}` : '';
      const snippet = violation.snippet ? ` | ${violation.snippet}` : '';
      process.stdout.write(
        `  ${rel}${where} [${violation.kind}] ${violation.match}${snippet}\n`
      );
    }
  }
  process.stdout.write(
    `${results.length - failures} passed, ${failures} failed\n`
  );
  return failures === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { lintText, lintFiles, loadGlossaryVerbs, MAX_MUST, MAX_HARD_RULES };
