#!/usr/bin/env node
'use strict';

// Renders the two benchmark charts for docs/assets/ from the measured 180-trial
// deepseek-flash run. Zero dependencies: emits hand-built SVG. Re-run after
// changing the data so the tracked SVGs never drift from docs/benchmark-results.md.

const fs = require('node:fs');
const path = require('node:path');

const OUT_DIR = path.join(__dirname, '..', 'docs', 'assets');

// ---- Chart 1: first-try vs final pass rate by arm and skills state ----
// First-try pass rate (%), from the 10-task N=3 run. Final pass was 100% everywhere.
const ARMS = ['A (raw)', 'B (compact)', 'C (expanded)'];
const firstTry = {
  OFF: [70, 70, 80],
  ON: [67, 73, 80],
};
const FINAL = 100;

function renderFirstTryChart() {
  const W = 720, H = 400;
  const padL = 56, padR = 24, padT = 40, padB = 64;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const yMax = 100;
  const x = (i) => padL + plotW * ((i + 0.5) / ARMS.length);
  const y = (v) => padT + plotH * (1 - v / yMax);

  const bars = [];
  const groupW = plotW / ARMS.length;
  const barW = groupW * 0.3;
  const colors = { OFF: '#2f5fd0', ON: '#b3261e' };
  ARMS.forEach((_arm, i) => {
    ['OFF', 'ON'].forEach((sk, j) => {
      const v = firstTry[sk][i];
      const bx = x(i) - barW + (j === 0 ? 0 : barW);
      const by = y(v);
      bars.push(
        `<rect x="${(bx).toFixed(1)}" y="${by.toFixed(1)}" width="${(barW).toFixed(1)}" height="${(padT + plotH - by).toFixed(1)}" fill="${colors[sk]}" opacity="0.85"/>`
      );
      bars.push(
        `<text x="${(bx + barW / 2).toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="#16181d">${v}%</text>`
      );
    });
  });

  // Final-pass line at 100%
  const finalY = y(FINAL);
  bars.push(
    `<line x1="${padL}" y1="${finalY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${finalY.toFixed(1)}" stroke="#1f7a4d" stroke-width="2" stroke-dasharray="5 4"/>`
  );
  bars.push(
    `<text x="${(W - padR).toFixed(1)}" y="${(finalY - 6).toFixed(1)}" text-anchor="end" font-size="12" fill="#1f7a4d">final pass 100% (all arms, all skills)</text>`
  );

  // Axes
  const ticks = [0, 25, 50, 75, 100];
  const grid = ticks
    .map(
      (t) =>
        `<line x1="${padL}" y1="${y(t).toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="#d5dae2" stroke-width="1"/>` +
        `<text x="${(padL - 8).toFixed(1)}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#4b5563">${t}%</text>`
    )
    .join('');
  const axisLabels = ARMS.map(
    (a, i) =>
      `<text x="${x(i).toFixed(1)}" y="${(H - padB + 20).toFixed(1)}" text-anchor="middle" font-size="12" fill="#16181d">${a}</text>`
  ).join('');

  const legendY = H - padB + 44;
  const legend =
    `<rect x="${padL}" y="${legendY}" width="12" height="12" fill="${colors.OFF}" opacity="0.85"/>` +
    `<text x="${padL + 18}" y="${legendY + 10}" font-size="12" fill="#16181d">skills OFF</text>` +
    `<rect x="${padL + 110}" y="${legendY}" width="12" height="12" fill="${colors.ON}" opacity="0.85"/>` +
    `<text x="${padL + 128}" y="${legendY + 10}" font-size="12" fill="#16181d">skills ON</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="First-try vs final pass rate by arm and skills state">
<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
<text x="${padL}" y="${padT - 16}" font-size="15" font-weight="700" fill="#16181d">First-try pass rate by arm and skills state</text>
<text x="${padL}" y="${padT}" font-size="11" fill="#4b5563">180 trials · 10 tasks · deepseek-flash · N=3</text>
${grid}
<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${(padT + plotH).toFixed(1)}" stroke="#16181d" stroke-width="1"/>
<line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${(padT + plotH).toFixed(1)}" stroke="#16181d" stroke-width="1"/>
${bars.join('\n')}
${axisLabels}
${legend}
</svg>`;
}

// ---- Chart 2: mean billed tokens per task, skills OFF vs ON ----
const TASKS = [
  ['v2-01', 1614, 4893],
  ['v2-02', 3339, 2333],
  ['v2-03', 3070, 3754],
  ['v2-04', 5345, 5327],
  ['v2-05', 450, 948],
  ['v2-06', 7426, 5628],
  ['v2-07', 3935, 9532],
  ['v2-08', 2065, 3948],
  ['v2-10', 5144, 6603],
  ['v2-12', 621, 1094],
];

function renderTokensChart() {
  const W = 780, H = 420;
  const padL = 64, padR = 24, padT = 40, padB = 70;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const yMax = 10000;
  const x = (i) => padL + plotW * ((i + 0.5) / TASKS.length);
  const y = (v) => padT + plotH * (1 - v / yMax);

  const colors = { OFF: '#2f5fd0', ON: '#b3261e' };
  const groupW = plotW / TASKS.length;
  const barW = groupW * 0.32;

  const bars = [];
  TASKS.forEach(([id, off, on], i) => {
    [
      ['OFF', off],
      ['ON', on],
    ].forEach(([sk, v], j) => {
      const bx = x(i) - barW + (j === 0 ? 0 : barW);
      const by = y(v);
      bars.push(
        `<rect x="${(bx).toFixed(1)}" y="${by.toFixed(1)}" width="${(barW).toFixed(1)}" height="${(padT + plotH - by).toFixed(1)}" fill="${colors[sk]}" opacity="0.85"/>`
      );
    });
  });

  const ticks = [0, 2500, 5000, 7500, 10000];
  const grid = ticks
    .map(
      (t) =>
        `<line x1="${padL}" y1="${y(t).toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="#d5dae2" stroke-width="1"/>` +
        `<text x="${(padL - 8).toFixed(1)}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#4b5563">${t >= 1000 ? t / 1000 + 'k' : t}</text>`
    )
    .join('');
  const labels = TASKS.map(
    ([id], i) =>
      `<text x="${x(i).toFixed(1)}" y="${(H - padB + 20).toFixed(1)}" text-anchor="middle" font-size="11" fill="#16181d">${id}</text>`
  ).join('');

  const legendY = H - padB + 44;
  const legend =
    `<rect x="${padL}" y="${legendY}" width="12" height="12" fill="${colors.OFF}" opacity="0.85"/>` +
    `<text x="${padL + 18}" y="${legendY + 10}" font-size="12" fill="#16181d">skills OFF</text>` +
    `<rect x="${padL + 110}" y="${legendY}" width="12" height="12" fill="${colors.ON}" opacity="0.85"/>` +
    `<text x="${padL + 128}" y="${legendY + 10}" font-size="12" fill="#16181d">skills ON</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Mean billed tokens per task, skills OFF versus ON">
<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
<text x="${padL}" y="${padT - 16}" font-size="15" font-weight="700" fill="#16181d">Mean billed tokens per task: skills OFF vs ON</text>
<text x="${padL}" y="${padT}" font-size="11" fill="#4b5563">billed = input + output (reasoning is a subset, never double-counted)</text>
${grid}
<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${(padT + plotH).toFixed(1)}" stroke="#16181d" stroke-width="1"/>
<line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${(padT + plotH).toFixed(1)}" stroke="#16181d" stroke-width="1"/>
${bars.join('\n')}
${labels}
${legend}
</svg>`;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'first-try-vs-final.svg'), renderFirstTryChart() + '\n');
fs.writeFileSync(path.join(OUT_DIR, 'skills-token-delta.svg'), renderTokensChart() + '\n');
console.log('wrote docs/assets/first-try-vs-final.svg and docs/assets/skills-token-delta.svg');
