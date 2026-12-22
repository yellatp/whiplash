#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: rename-project.cjs [--dry-run] [--root <dir>] [--json]

Read project.json and rename legacy brand and skill tokens across the repository:
content, directories, commands, plugin manifests and docs. Skips ./references/,
./.git/, CHANGELOG.md and docs/rename-inventory.md. --dry-run prints the change list
without writing.`;

const LEGACY_BRAND = ['ed', 'ict', '-skill'].join('');
const LEGACY_PREVIEW = `${LEGACY_BRAND}-preview`;
const LEGACY_LAST = `${LEGACY_BRAND}-last`;
const LEGACY_SETUP = `${LEGACY_BRAND}-setup`;
const LEGACY_STATE = ['.dic', 'tator'].join('');
const LEGACY_WORD = ['dic', 'tator'].join('');
const LEGACY_ENV = ['ED', 'ICT_'].join('');
const LEGACY_CAMEL = ['ed', 'ict', 'Skill'].join('');
const LEGACY_CAMEL_TITLE = ['Ed', 'ict', 'Skill'].join('');

const SKIP_FIRST = new Set(['.git', 'node_modules', '.whiplash']);
const SKIP_FILES = new Set(['CHANGELOG.md', 'docs/rename-inventory.md']);

const NEW_NAMES = {
  core: 'compile-directive',
  preview: 'preview-directive',
  last: 'show-last-directive',
  setup: 'setup-project',
};

function walk(root, rel = '') {
  const out = [];
  const dir = rel ? path.join(root, rel) : root;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_FIRST.has(entry.name)) continue;
      if (rel === '' && entry.name === 'references') continue;
      out.push(...walk(root, childRel));
    } else if (entry.isFile()) {
      out.push(childRel.split(path.sep).join('/'));
    }
  }
  return out;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function transformContent(text, brand) {
  let out = text;
  const slash = (token, replacement) => {
    out = out.split(`/${token}`).join(`/${replacement}`);
  };
  const pathPrefix = (token, replacement) => {
    out = out.split(`skills/${token}`).join(`skills/${replacement}`);
  };

  pathPrefix(LEGACY_BRAND, NEW_NAMES.core);
  slash(LEGACY_PREVIEW, `${brand.name}:${NEW_NAMES.preview}`);
  slash(LEGACY_LAST, `${brand.name}:${NEW_NAMES.last}`);
  slash(LEGACY_SETUP, `${brand.name}:${NEW_NAMES.setup}`);
  out = out.split(`../${LEGACY_BRAND}/`).join(`../${NEW_NAMES.core}/`);
  out = out.replace(
    new RegExp(`(?<![\\w./-])/${escapeRegExp(LEGACY_BRAND)}(?![\\w-])`, 'g'),
    `/${brand.name}:${NEW_NAMES.core}`
  );

  out = out.split(LEGACY_PREVIEW).join(NEW_NAMES.preview);
  out = out.split(LEGACY_LAST).join(NEW_NAMES.last);
  out = out.split(LEGACY_SETUP).join(NEW_NAMES.setup);

  out = out.split(LEGACY_CAMEL).join('whiplash');
  out = out.split(LEGACY_CAMEL_TITLE).join('Whiplash');
  out = out.replace(new RegExp(LEGACY_ENV, 'g'), 'WHIPLASH_');

  out = out.split(LEGACY_STATE).join(brand.state_dir);
  out = out.replace(new RegExp(`a ${LEGACY_WORD}al command compiler`, 'gi'), brand.tagline);
  out = out.replace(new RegExp(`\\b${LEGACY_WORD}\\b`, 'gi'), brand.name);

  out = out.split(LEGACY_BRAND).join(brand.name);
  out = out.replace(new RegExp(`\\b${LEGACY_BRAND.replace('-skill', '')}\\b`, 'gi'), brand.name);

  if (out.startsWith('---\n') || out.startsWith('---\r\n')) {
    const newline = out.includes('\r\n') ? '\r\n' : '\n';
    const parts = out.split(newline);
    if (parts[0] === '---') {
      const end = parts.indexOf('---', 1);
      if (end > 0) {
        for (let i = 1; i < end; i += 1) {
          if (parts[i] === `name: ${brand.name}`) parts[i] = `name: ${NEW_NAMES.core}`;
        }
        out = parts.join(newline);
      }
    }
  }
  return out;
}

function renamePath(rel, brand) {
  if (rel.startsWith(`skills/${LEGACY_BRAND}/`)) {
    return rel.replace(`skills/${LEGACY_BRAND}/`, `skills/${NEW_NAMES.core}/`);
  }
  if (rel.startsWith(`skills/${LEGACY_PREVIEW}/`)) {
    return rel.replace(`skills/${LEGACY_PREVIEW}/`, `skills/${NEW_NAMES.preview}/`);
  }
  if (rel.startsWith(`skills/${LEGACY_LAST}/`)) {
    return rel.replace(`skills/${LEGACY_LAST}/`, `skills/${NEW_NAMES.last}/`);
  }
  if (rel.startsWith(`skills/${LEGACY_SETUP}/`)) {
    return rel.replace(`skills/${LEGACY_SETUP}/`, `skills/${NEW_NAMES.setup}/`);
  }
  if (rel.startsWith('commands/')) {
    const name = rel.slice('commands/'.length);
    if (name === `${LEGACY_PREVIEW}.md`) return `commands/${NEW_NAMES.preview}.md`;
    if (name === `${LEGACY_LAST}.md`) return `commands/${NEW_NAMES.last}.md`;
    if (name === `${LEGACY_SETUP}.md`) return `commands/${NEW_NAMES.setup}.md`;
    if (name === `${LEGACY_BRAND}.md`) return `commands/${NEW_NAMES.core}.md`;
  }
  if (rel === `.pi/extensions/${LEGACY_BRAND}.ts`) {
    return `.pi/extensions/${brand.name}.ts`;
  }
  if (rel === `evals/routing/${LEGACY_BRAND}.json`) {
    return `evals/routing/${NEW_NAMES.core}.json`;
  }
  return rel;
}

function plan(root, brand, options = {}) {
  const renames = [];
  const rewrites = [];
  for (const rel of walk(root).sort()) {
    if (SKIP_FILES.has(rel)) continue;
    const full = path.join(root, rel);
    const oldText = fs.readFileSync(full, 'utf8');
    const newText = transformContent(oldText, brand);
    if (newText !== oldText) rewrites.push({ rel, oldText, newText });
    const newRel = renamePath(rel, brand);
    if (newRel !== rel) renames.push({ from: rel, to: newRel });
  }
  return { renames, rewrites };
}

function pruneEmptyDirs(root, rel = '') {
  const dir = rel ? path.join(root, rel) : root;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || SKIP_FIRST.has(entry.name)) continue;
    if (rel === '' && entry.name === 'references') continue;
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    pruneEmptyDirs(root, childRel);
    const childDir = path.join(root, childRel);
    if (fs.readdirSync(childDir).length === 0) fs.rmdirSync(childDir);
  }
}

function apply(root, brand, dryRun) {
  const { renames, rewrites } = plan(root, brand);
  if (dryRun) return { dry_run: true, renames, rewrites: rewrites.map((item) => item.rel) };
  for (const item of rewrites) {
    fs.writeFileSync(path.join(root, item.rel), item.newText);
  }
  for (const item of renames) {
    const from = path.join(root, item.from);
    const to = path.join(root, item.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
  }
  pruneEmptyDirs(root);
  return { dry_run: false, renames, rewrites: rewrites.map((item) => item.rel) };
}

function parseArgs(argv, defaultRoot) {
  const args = { root: defaultRoot, dryRun: false, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--root') {
      i += 1;
      if (i >= argv.length) throw new Error('--root requires a directory');
      args.root = path.resolve(argv[i]);
    } else throw new Error(`unexpected argument: ${arg}`);
  }
  return args;
}

function main() {
  const repoRoot = path.resolve(__dirname, '..');
  let args;
  try {
    args = parseArgs(process.argv.slice(2), repoRoot);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  let brand;
  try {
    brand = JSON.parse(fs.readFileSync(path.join(args.root, 'project.json'), 'utf8'));
    if (!brand.name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(brand.name)) {
      throw new Error('project.json name must be lowercase kebab-case');
    }
    if (!brand.state_dir) throw new Error('project.json state_dir is required');
  } catch (error) {
    process.stderr.write(`invalid project.json: ${error.message}\n`);
    return 2;
  }
  const result = apply(args.root, brand, args.dryRun);
  if (args.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  }
  const verb = result.dry_run ? 'WOULD RENAME' : 'RENAME';
  for (const item of result.renames) process.stdout.write(`${verb} ${item.from} -> ${item.to}\n`);
  const verb2 = result.dry_run ? 'WOULD REWRITE' : 'REWRITE';
  for (const file of result.rewrites) process.stdout.write(`${verb2} ${file}\n`);
  process.stdout.write(
    `${result.rewrites.length} content rewrite(s), ${result.renames.length} path rename(s)${result.dry_run ? ' (dry run)' : ''}\n`
  );
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { transformContent, renamePath, plan };
