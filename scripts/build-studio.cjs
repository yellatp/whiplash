#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HELP = `Usage: build-studio.cjs [--studio ui|flow|data|all] [--out-dir <dir>] [--root <dir>] [--check] [--json]

Inline shared shell, core, UI, catalog JSON and JSON Schema into one offline
HTML file per studio. Deterministic: identical inputs produce identical bytes.
--check compares existing outputs with a fresh build and exits 1 on drift.`;

const STUDIOS = ['ui', 'flow', 'data'];
const TITLES = {
  ui: 'UI design studio',
  flow: 'Flow design studio',
  data: 'Data design studio',
};

function escapeScript(value) {
  return value.replace(/<\/script/gi, '<\\/script');
}

function readSorted(dir, suffix) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => !suffix || name.endsWith(suffix))
    .sort()
    .map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') }));
}

function mergeCatalog(catalogDir) {
  const merged = { dimensions: [], defaults: {}, rules: [] };
  for (const file of readSorted(catalogDir, '.json')) {
    const data = JSON.parse(file.text);
    if (Array.isArray(data.dimensions)) merged.dimensions.push(...data.dimensions);
    if (data.defaults && typeof data.defaults === 'object') {
      for (const [key, value] of Object.entries(data.defaults)) {
        if (Array.isArray(value) && Array.isArray(merged.defaults[key])) merged.defaults[key].push(...value);
        else merged.defaults[key] = value;
      }
    }
    if (Array.isArray(data.rules)) merged.rules.push(...data.rules);
    if (data.meta) merged.meta = Object.assign(merged.meta || {}, data.meta);
  }
  return merged;
}

function buildHtml(root, studio, project) {
  const studioRoot = path.join(root, 'studios', studio);
  const sharedRoot = path.join(root, 'studios', 'shared');
  const shell = fs.readFileSync(path.join(sharedRoot, 'shell.html'), 'utf8');
  const catalog = mergeCatalog(path.join(studioRoot, 'catalog'));
  const schemaPath = path.join(studioRoot, 'schema', `${studio}-spec.schema.json`);
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const core = readSorted(path.join(sharedRoot, 'core'), '.js')
    .map((file) => `/* core/${file.name} */\n${file.text}`)
    .join('\n');
  const ui = readSorted(path.join(sharedRoot, 'ui'), '.js')
    .map((file) => `/* ui/${file.name} */\n${file.text}`)
    .join('\n');
  const boot = [
    `window.WH_PROJECT = ${escapeScript(JSON.stringify(project))};`,
    `window.WH_STUDIO = ${JSON.stringify(studio)};`,
    `window.WH_CATALOG = ${escapeScript(JSON.stringify(catalog))};`,
    `window.WH_SCHEMA = ${escapeScript(JSON.stringify(schema))};`,
  ].join('\n');
  const script = [boot, core, ui].join('\n');
  return shell
    .replace('__TITLE__', TITLES[studio])
    .replace('/*__BOOT__*/', () => script);
}

function parseArgs(argv) {
  const args = {
    studio: 'all',
    outDir: undefined,
    root: path.resolve(__dirname, '..'),
    check: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--check') args.check = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--studio') {
      i += 1;
      if (i >= argv.length) throw new Error('--studio requires a value');
      args.studio = argv[i];
    } else if (arg === '--out-dir') {
      i += 1;
      if (i >= argv.length) throw new Error('--out-dir requires a directory');
      args.outDir = path.resolve(argv[i]);
    } else if (arg === '--root') {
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
  const studios = args.studio === 'all' ? STUDIOS : args.studio.split(',');
  for (const studio of studios) {
    if (!STUDIOS.includes(studio)) {
      process.stderr.write(`unknown studio: ${studio}\n`);
      return 2;
    }
  }
  const outDir = args.outDir || path.join(args.root, 'studios', 'dist');
  let project = { name: 'whiplash', tagline: '', specs_dir: '.whiplash/specs', state_dir: '.whiplash' };
  const projectPath = path.join(args.root, 'project.json');
  if (fs.existsSync(projectPath)) project = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
  const results = [];
  for (const studio of studios) {
    const html = buildHtml(args.root, studio, project);
    const outFile = path.join(outDir, `${studio}-studio.html`);
    if (args.check) {
      const existing = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : null;
      const match = existing === html;
      results.push({ studio, outFile, match, bytes: Buffer.byteLength(html) });
      if (!match) process.stderr.write(`drift: ${outFile}\n`);
    } else {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(outFile, html);
      results.push({ studio, outFile, bytes: Buffer.byteLength(html) });
    }
  }
  if (args.json) process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  else for (const item of results) process.stdout.write(`${args.check ? (item.match ? 'OK' : 'DRIFT') : 'BUILT'} ${item.outFile} (${item.bytes} bytes)\n`);
  if (args.check && results.some((item) => !item.match)) return 1;
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { buildHtml, mergeCatalog };
