'use strict';

// Loads a real operational skill's SKILL.md and extracts a bounded prompt
// (Overview + Process + Hard rules, capped) so the skills flag injects actual
// repo skill content — not a placeholder. The extracted text is counted as
// LOCAL tokens (non-billed) by the driver.

const fs = require('node:fs');
const path = require('node:path');

const SKILLS_ROOT = path.join(__dirname, '..', '..', 'skills');

function skillDir(name) {
  return path.join(SKILLS_ROOT, name);
}

function stripFrontmatter(text) {
  const m = /^---\s*\n[\s\S]*?\n---\s*\n?/.exec(text);
  return m ? text.slice(m[0].length) : text;
}

function section(text, heading) {
  const re = new RegExp(`^##\\s+${heading}\\s*$`, 'm');
  const start = text.search(re);
  if (start === -1) return '';
  const rest = text.slice(start);
  const lines = rest.split(/\r?\n/);
  const out = [];
  for (let i = 1; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n').trim();
}

function loadSkillPrompt(name, cap) {
  const limit = cap || 1500;
  const dir = skillDir(name);
  const file = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(file)) return null;
  const text = stripFrontmatter(fs.readFileSync(file, 'utf8'));

  const parts = [];
  const overview = section(text, 'Overview');
  const process = section(text, 'Process');
  const rules = section(text, 'Hard rules');
  if (overview) parts.push(`Skill ${name} — overview:\n${overview}`);
  if (process) parts.push(`Skill ${name} — process:\n${process}`);
  if (rules) parts.push(`Skill ${name} — hard rules:\n${rules}`);

  const joined = parts.join('\n\n');
  return joined.length > limit ? joined.slice(0, limit) : joined;
}

module.exports = { loadSkillPrompt, skillDir, SKILLS_ROOT };
