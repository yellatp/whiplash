(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory();
  root.WH = Object.assign(root.WH || {}, api);
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function selectionDimensions(catalog) {
    return (catalog.dimensions || []).filter((dim) => !dim.kind || dim.kind === 'selection');
  }

  function paletteDimensions(catalog) {
    return (catalog.dimensions || []).filter((dim) => dim.kind === 'palette');
  }

  function findOption(catalog, field, optionId) {
    const dim = (catalog.dimensions || []).find((item) => item.id === field);
    if (!dim) return null;
    return (dim.options || []).find((option) => option.id === optionId) || null;
  }

  function createState(catalog, studio) {
    const values = {};
    for (const dim of selectionDimensions(catalog)) {
      const fallback = dim.default || (dim.options && dim.options[0] && dim.options[0].id) || '';
      values[dim.id] = fallback;
    }
    const custom = clone((catalog && catalog.defaults) || {});
    return {
      studio,
      values,
      custom,
      locked: {},
      view: 'default',
      compare: null,
    };
  }

  function applySets(catalog, values, option, locked) {
    if (!option || !option.sets) return;
    for (const [field, optionId] of Object.entries(option.sets)) {
      if (locked && locked[field]) continue;
      if (Object.prototype.hasOwnProperty.call(values, field)) values[field] = optionId;
    }
  }

  function setValue(state, catalog, field, optionId) {
    if (!Object.prototype.hasOwnProperty.call(state.values, field)) return state;
    if (state.locked[field]) return state;
    state.values[field] = optionId;
    const option = findOption(catalog, field, optionId);
    applySets(catalog, state.values, option, state.locked);
    return state;
  }

  function toggleLock(state, field) {
    state.locked[field] = !state.locked[field];
    return state;
  }

  function shuffledValues(state, catalog, locked, rng) {
    const random = rng || Math.random;
    const next = clone(state.values);
    const skip = locked || {};
    for (const dim of selectionDimensions(catalog)) {
      if (skip[dim.id] || !dim.options || dim.options.length === 0) continue;
      const current = next[dim.id];
      let pick = dim.options[Math.floor(random() * dim.options.length)].id;
      if (dim.options.length > 1 && pick === current) {
        const alternatives = dim.options.filter((option) => option.id !== current);
        pick = alternatives[Math.floor(random() * alternatives.length)].id;
      }
      next[dim.id] = pick;
      applySets(catalog, next, findOption(catalog, dim.id, pick), skip);
    }
    return next;
  }

  function shuffleState(state, catalog, rng) {
    const next = clone(state);
    next.values = shuffledValues(state, catalog, state.locked, rng);
    return next;
  }

  return {
    clone,
    selectionDimensions,
    paletteDimensions,
    findOption,
    createState,
    applySets,
    setValue,
    toggleLock,
    shuffledValues,
    shuffleState,
  };
});
