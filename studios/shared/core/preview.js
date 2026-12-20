(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory();
  root.FK = Object.assign(root.FK || {}, api);
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderPreview(preview, fallbackLabel) {
    const p = preview || {};
    const type = p.type || 'swatch';
    const label = escapeHtml(p.label || fallbackLabel || '');
    if (type === 'palette' && Array.isArray(p.colors)) {
      const swatches = p.colors
        .map((color) => `<span class="pv-dot" style="background:${escapeHtml(color)}"></span>`)
        .join('');
      return `<span class="pv pv-palette" aria-hidden="true">${swatches}</span>`;
    }
    if (type === 'type') {
      const family = escapeHtml(p.fontFamily || 'system-ui, sans-serif');
      const weight = Number(p.weight) || 600;
      return `<span class="pv pv-type" style="font-family:${family};font-weight:${weight}" aria-hidden="true">${escapeHtml(p.sample || 'Aa')}</span>`;
    }
    if (type === 'shape') {
      const radius = escapeHtml(p.radius === undefined ? '8px' : `${p.radius}px`);
      const border = escapeHtml(p.border || '1px solid currentColor');
      return `<span class="pv pv-shape" style="border-radius:${radius};border:${border}" aria-hidden="true">${label}</span>`;
    }
    if (type === 'motion') {
      return `<span class="pv pv-motion" aria-hidden="true"><span class="pv-motion-bar" style="animation-duration:${escapeHtml(p.duration || '300ms')};animation-timing-function:${escapeHtml(p.easing || 'ease')}"></span></span>`;
    }
    if (type === 'layout') {
      const kind = escapeHtml(p.layout || 'single');
      const cells = Array.from({ length: Number(p.cells) || 4 }, (_, i) => `<i></i>`).join('');
      return `<span class="pv pv-layout pv-layout-${kind}" aria-hidden="true">${cells}</span>`;
    }
    if (type === 'wireframe') {
      const blocks = Array.isArray(p.blocks) ? p.blocks : ['header', 'hero', 'list'];
      return `<span class="pv pv-wireframe" aria-hidden="true">${blocks
        .map((block) => `<i class="wf-${escapeHtml(block)}"></i>`)
        .join('')}</span>`;
    }
    if (type === 'node') {
      return `<span class="pv pv-node pv-node-${escapeHtml(p.nodeType || 'screen')}" aria-hidden="true">${label}</span>`;
    }
    if (type === 'badge') {
      return `<span class="pv pv-badge" aria-hidden="true">${label}</span>`;
    }
    if (type === 'storage') {
      return `<span class="pv pv-storage" aria-hidden="true"><b>${escapeHtml(p.glyph || 'DB')}</b><span>${label}</span></span>`;
    }
    if (type === 'chart') {
      const bars = (Array.isArray(p.bars) ? p.bars : [3, 6, 4, 8]).map((value) =>
        `<i style="height:${Math.max(2, Math.min(100, Number(value) || 4) * 8)}%"></i>`
      ).join('');
      return `<span class="pv pv-chart" aria-hidden="true">${bars}</span>`;
    }
    if (type === 'icon') {
      return `<span class="pv pv-icon" aria-hidden="true">${escapeHtml(p.glyph || '◆')}</span>`;
    }
    const color = escapeHtml(p.color || '#9aa4b2');
    const accent = escapeHtml(p.accent || '#2f5fd0');
    return `<span class="pv pv-swatch" style="background:linear-gradient(135deg, ${color} 0 55%, ${accent} 55% 100%)" aria-hidden="true"></span>`;
  }

  return { escapeHtml, renderPreview };
});
