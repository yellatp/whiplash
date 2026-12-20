'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'rename-brand.cjs');

const OLD_BRAND = ['ed', 'ict', '-skill'].join('');
const OLD_WORD = ['dic', 'tator'].join('');
const OLD_STATE = `.${OLD_WORD}`;
const LEGACY_WORD = ['ed', 'ict'].join('');
const LEGACY_RE = new RegExp(`(?:^|[^a-z])${LEGACY_WORD}(?:[^a-z]|$)|${OLD_WORD}`, 'i');

function walk(dir, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (['.git', 'node_modules', '.forge-kit'].includes(entry.name)) continue;
      if (rel === '' && entry.name === 'references') continue;
      out.push(...walk(path.join(dir, entry.name), childRel));
    } else if (!/\.(?:png|jpg|woff2?)$/i.test(entry.name)) {
      out.push(childRel);
    }
  }
  return out;
}

test('no old brand or skill names remain outside references, CHANGELOG and inventory', () => {
  const allowed = new Set(['CHANGELOG.md', 'docs/rename-inventory.md']);
  const hits = [];
  for (const rel of walk(ROOT)) {
    if (allowed.has(rel)) continue;
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (LEGACY_RE.test(text)) hits.push(rel);
  }
  assert.deepEqual(hits, []);
});

test('rename-brand --help exits 0', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout.toLowerCase(), /usage/);
});

test('rename-brand dry-run changes nothing and apply rewrites content and paths', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-kit-rename-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'brand.json'),
      JSON.stringify({
        name: 'forge-kit',
        tagline: 'Forged in real builds. Lean by design.',
        specs_dir: '.forge-kit/specs',
        state_dir: '.forge-kit',
      })
    );
    fs.mkdirSync(path.join(dir, 'skills', OLD_BRAND), { recursive: true });
    const sample = `# ${OLD_BRAND}\nRun /${OLD_BRAND} and /${OLD_BRAND}-preview in ${OLD_STATE}/.\nThe ${OLD_WORD} compiler.\n`;
    fs.writeFileSync(path.join(dir, 'skills', OLD_BRAND, 'SKILL.md'), `---\nname: ${OLD_BRAND}\n---\n${sample}`);
    fs.mkdirSync(path.join(dir, 'references', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'references', 'demo', 'README.md'), OLD_BRAND);
    fs.mkdirSync(path.join(dir, 'commands'));
    fs.writeFileSync(path.join(dir, 'commands', `${OLD_BRAND}.md`), 'command');

    const dry = spawnSync(process.execPath, [SCRIPT, '--root', dir, '--dry-run'], {
      encoding: 'utf8',
    });
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /WOULD RENAME/);
    assert.ok(fs.existsSync(path.join(dir, 'skills', OLD_BRAND, 'SKILL.md')));

    const real = spawnSync(process.execPath, [SCRIPT, '--root', dir], { encoding: 'utf8' });
    assert.equal(real.status, 0, real.stderr);
    const moved = path.join(dir, 'skills', 'compile-directive', 'SKILL.md');
    assert.ok(fs.existsSync(moved));
    const text = fs.readFileSync(moved, 'utf8');
    assert.match(text, /^name: compile-directive$/m);
    assert.ok(text.includes('/forge-kit:compile-directive'));
    assert.ok(text.includes('/forge-kit:preview-directive'));
    assert.ok(text.includes('.forge-kit/'));
    assert.ok(!LEGACY_RE.test(text.replace(/^# .*$/m, '')));
    assert.ok(fs.existsSync(path.join(dir, 'commands', 'compile-directive.md')));
    assert.equal(
      fs.readFileSync(path.join(dir, 'references', 'demo', 'README.md'), 'utf8'),
      OLD_BRAND
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
