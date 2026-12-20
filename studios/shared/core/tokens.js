(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const deps = isNode ? require('./state.js') : root.FK || {};
  const api = factory(deps);
  root.FK = Object.assign(root.FK || {}, api);
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (stateApi) {
  'use strict';

  const DEFAULT_PALETTE = {
    primary: '#2f5fd0',
    surface: '#ffffff',
    background: '#f5f6f8',
    text: '#16181d',
    success: '#1f7a4d',
    warning: '#a86500',
    danger: '#b3261e',
    accent: '#7a4bd1',
  };

  function normalizeHex(hex) {
    let value = String(hex || '').trim();
    if (!value.startsWith('#')) value = `#${value}`;
    if (value.length === 4) {
      value = `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`;
    }
    return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null;
  }

  function hexToRgb(hex) {
    const normalized = normalizeHex(hex);
    if (!normalized) return null;
    return {
      r: parseInt(normalized.slice(1, 3), 16),
      g: parseInt(normalized.slice(3, 5), 16),
      b: parseInt(normalized.slice(5, 7), 16),
    };
  }

  function channelToLinear(channel) {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function luminance(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return 0;
    return (
      0.2126 * channelToLinear(rgb.r) +
      0.7152 * channelToLinear(rgb.g) +
      0.0722 * channelToLinear(rgb.b)
    );
  }

  function contrastRatio(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    const lighter = Math.max(la, lb);
    const darker = Math.min(la, lb);
    return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
  }

  function selectionOptions(selections, catalog) {
    const map = {};
    for (const dim of (catalog && catalog.dimensions) || []) {
      if (dim.kind && dim.kind !== 'selection') continue;
      const option = (dim.options || []).find((item) => item.id === selections[dim.id]);
      map[dim.id] = option ? option.data || {} : {};
    }
    return map;
  }

  function deriveTokens(selections, catalog) {
    const data = selectionOptions(selections, catalog || { dimensions: [] });
    const palette = Object.assign({}, DEFAULT_PALETTE, data.color || {});
    const typography = Object.assign(
      {
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        headingFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        scaleRatio: 1.25,
        baseSize: '16px',
        lineHeight: 1.5,
        letterSpacing: '0em',
        weightBody: 400,
        weightHeading: 700,
      },
      data.typography || {}
    );
    const layout = Object.assign(
      {
        containerWidth: '72rem',
        breakpoints: ['40rem', '64rem', '80rem'],
        spacingUnit: 8,
        density: 'comfortable',
      },
      data.layoutSystem || {},
      data.layout || {}
    );
    const borders = Object.assign(
      {
        radius: 8,
        borderWidth: '1px',
        borderStyle: 'solid',
        radiusScale: null,
      },
      data.borders || {}
    );
    const elevation = Object.assign(
      { shadow: '0 1px 2px rgba(0,0,0,0.08), 0 2px 8px rgba(0,0,0,0.06)' },
      data.elevation || {}
    );
    const motion = Object.assign(
      { duration: '160ms', easing: 'cubic-bezier(0.2, 0, 0, 1)' },
      data.motion || {}
    );
    const unit = Number(layout.spacingUnit) || 8;
    const spacingScale = [0, 1, 2, 3, 4, 6, 8, 12].map((step) => `${step * unit}px`);
    const baseRadius = Number(borders.radius);
    const radiusScale =
      Array.isArray(borders.radiusScale) && borders.radiusScale.length > 0
        ? borders.radiusScale.map((value) => `${value}px`)
        : [0, 0.5, 1, 1.5, 2].map((factor) => `${Math.round(baseRadius * factor)}px`);
    const textOnSurface = contrastRatio(palette.text, palette.surface);
    const primaryOnSurface = contrastRatio(palette.primary, palette.surface);
    const textOnBackground = contrastRatio(palette.text, palette.background);

    return {
      color: palette,
      typography,
      layout: {
        containerWidth: layout.containerWidth,
        breakpoints: layout.breakpoints,
        spacingUnit: `${unit}px`,
        spacingScale,
        density: layout.density,
      },
      radius: { scale: radiusScale, borderWidth: borders.borderWidth, borderStyle: borders.borderStyle },
      elevation: { shadow: elevation.shadow, style: elevation.style || 'soft' },
      motion: { duration: motion.duration, easing: motion.easing },
      contrast: {
        textOnSurface,
        primaryOnSurface,
        textOnBackground,
        wcagAA: textOnSurface >= 4.5 && primaryOnSurface >= 3,
        wcagAAA: textOnSurface >= 7 && primaryOnSurface >= 4.5,
      },
    };
  }

  function tokensToVars(tokens) {
    const vars = {};
    const color = tokens.color || {};
    for (const role of ['primary', 'surface', 'background', 'text', 'success', 'warning', 'danger', 'accent']) {
      if (color[role] !== undefined) vars[`color-${role}`] = String(color[role]);
    }
    const t = tokens.typography || {};
    if (t.fontFamily) vars['typography-font-family'] = String(t.fontFamily);
    if (t.headingFamily) vars['typography-heading-family'] = String(t.headingFamily);
    if (t.scaleRatio !== undefined) vars['typography-scale-ratio'] = String(t.scaleRatio);
    if (t.baseSize) vars['typography-base-size'] = String(t.baseSize);
    if (t.lineHeight !== undefined) vars['typography-line-height'] = String(t.lineHeight);
    if (t.letterSpacing !== undefined) vars['typography-letter-spacing'] = String(t.letterSpacing);
    if (t.weightBody !== undefined) vars['typography-weight-body'] = String(t.weightBody);
    if (t.weightHeading !== undefined) vars['typography-weight-heading'] = String(t.weightHeading);
    const l = tokens.layout || {};
    if (l.containerWidth) vars['layout-container-width'] = String(l.containerWidth);
    if (Array.isArray(l.breakpoints)) {
      const names = ['sm', 'md', 'lg', 'xl'];
      l.breakpoints.forEach((value, index) => {
        vars[`layout-breakpoint-${names[index] || `b${index + 1}`}`] = String(value);
      });
    }
    if (l.spacingUnit) vars['layout-spacing-unit'] = String(l.spacingUnit);
    if (l.density) vars['layout-density'] = String(l.density);
    if (Array.isArray(l.spacingScale)) {
      l.spacingScale.forEach((value, index) => {
        vars[`layout-space-${index}`] = String(value);
      });
    }
    const r = tokens.radius || {};
    if (Array.isArray(r.scale)) {
      const names = ['none', 'sm', 'md', 'lg', 'xl'];
      r.scale.forEach((value, index) => {
        vars[`radius-${names[index] || `r${index + 1}`}`] = String(value);
      });
    }
    if (r.borderWidth) vars['border-width'] = String(r.borderWidth);
    if (r.borderStyle) vars['border-style'] = String(r.borderStyle);
    const e = tokens.elevation || {};
    if (e.shadow) vars['elevation-shadow'] = String(e.shadow);
    const m = tokens.motion || {};
    if (m.duration) vars['motion-duration'] = String(m.duration);
    if (m.easing) vars['motion-easing'] = String(m.easing);
    const c = tokens.contrast || {};
    if (c.textOnSurface !== undefined) vars['contrast-text-on-surface'] = String(c.textOnSurface);
    if (c.primaryOnSurface !== undefined) vars['contrast-primary-on-surface'] = String(c.primaryOnSurface);
    if (c.wcagAA !== undefined) vars['contrast-wcag-aa'] = String(c.wcagAA);
    if (c.wcagAAA !== undefined) vars['contrast-wcag-aaa'] = String(c.wcagAAA);
    return vars;
  }

  function toCssVariables(tokens) {
    const vars = tokensToVars(tokens);
    const lines = Object.keys(vars)
      .sort()
      .map((name) => `  --${name}: ${vars[name]};`);
    return `:root {\n${lines.join('\n')}\n}\n`;
  }

  function parseCssVariables(cssText) {
    const vars = {};
    const regex = /--([a-zA-Z0-9-]+)\s*:\s*([^;]+);/g;
    let match;
    while ((match = regex.exec(String(cssText || ''))) !== null) {
      vars[match[1]] = match[2].trim();
    }
    return vars;
  }

  function checkTokens(spec, cssText) {
    const expected = tokensToVars((spec && spec.tokens) || {});
    const actual = parseCssVariables(cssText);
    const missing = [];
    const mismatched = [];
    for (const [name, value] of Object.entries(expected)) {
      if (!Object.prototype.hasOwnProperty.call(actual, name)) {
        missing.push(name);
      } else if (actual[name].replace(/\s+/g, ' ').trim() !== String(value).replace(/\s+/g, ' ').trim()) {
        mismatched.push({ name, expected: value, actual: actual[name] });
      }
    }
    const extra = Object.keys(actual).filter((name) => !Object.prototype.hasOwnProperty.call(expected, name));
    return { pass: missing.length === 0 && mismatched.length === 0, missing, mismatched, extra, expected };
  }

  return {
    normalizeHex,
    hexToRgb,
    luminance,
    contrastRatio,
    deriveTokens,
    tokensToVars,
    toCssVariables,
    parseCssVariables,
    checkTokens,
  };
});
