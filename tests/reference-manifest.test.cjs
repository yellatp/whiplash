'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('reference manifest lists all 15 references with required fields', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'docs', 'reference-manifest.json'), 'utf8')
  );
  assert.equal(manifest.schema_version, 1);
  const refs = manifest.references;
  assert.equal(refs.length, 15);
  const required = [
    'name',
    'url',
    'commit_sha',
    'license_spdx',
    'license_file_path',
    'cloned_at',
    'borrow_allowed',
  ];
  const names = new Set();
  for (const ref of refs) {
    for (const field of required) {
      assert.ok(Object.prototype.hasOwnProperty.call(ref, field), `${ref.name}: ${field}`);
    }
    assert.match(ref.commit_sha, /^[0-9a-f]{40}$/, ref.name);
    assert.match(ref.url, /^https:\/\/github\.com\//, ref.name);
    assert.equal(typeof ref.borrow_allowed, 'boolean', ref.name);
    assert.ok(!names.has(ref.name), `duplicate ${ref.name}`);
    names.add(ref.name);
  }
  const concerto = refs.find((ref) => ref.name === 'agents-concerto');
  assert.equal(concerto.borrow_allowed, false);
  assert.equal(concerto.license_spdx, 'NOASSERTION');
  const anthropics = refs.find((ref) => ref.name === 'anthropics-skills');
  assert.equal(anthropics.license_file_path, 'skills/skill-creator/LICENSE.txt');
  assert.equal(anthropics.borrow_allowed, true);
});

test('manifest urls match NOTICE and reference notes', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'docs', 'reference-manifest.json'), 'utf8')
  );
  const notice = fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
  const notes = fs.readFileSync(path.join(ROOT, 'docs', 'reference-notes.md'), 'utf8');
  for (const ref of manifest.references) {
    assert.ok(notice.includes(ref.url), `NOTICE missing ${ref.name}`);
    assert.ok(notes.includes(ref.url), `reference notes missing ${ref.name}`);
  }
});
