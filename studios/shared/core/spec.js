(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const deps = isNode
    ? Object.assign(
        {},
        require('./state.js'),
        require('./tokens.js'),
        require('./models.js')
      )
    : root.WH || {};
  const api = factory(deps);
  root.WH = Object.assign(root.WH || {}, api);
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (WH) {
  'use strict';

  function buildSpec(studio, state, catalog, options) {
    const opts = options || {};
    const createdAt = opts.now || new Date().toISOString();
    const values = JSON.parse(JSON.stringify(state.values || {}));
    const custom = JSON.parse(JSON.stringify(state.custom || {}));
    if (studio === 'ui') {
      const base = {
        schema_version: 1,
        studio: 'ui',
        created_at: createdAt,
        selections: values,
      };
      base.tokens = WH.deriveTokens(values, catalog || { dimensions: [] });
      return base;
    }
    if (studio === 'flow') {
      return {
        schema_version: 1,
        studio: 'flow',
        created_at: createdAt,
        selections: {
          screens: custom.screens || [],
          transitions: custom.transitions || [],
          features: custom.features || [],
          roles: custom.roles || [],
        },
      };
    }
    if (studio === 'data') {
      const selections = {
        storage: custom.storage || 'relational',
        entities: custom.entities || [],
        relations: custom.relations || [],
        accessPatterns: custom.accessPatterns || [],
        apiStyle: custom.apiStyle || 'REST',
        nonFunctional: custom.nonFunctional || {},
      };
      selections.recommendation = WH.recommendStorage(selections, catalog || { rules: [] });
      return {
        schema_version: 1,
        studio: 'data',
        created_at: createdAt,
        selections,
      };
    }
    return {
      schema_version: 1,
      studio,
      created_at: createdAt,
      selections: values,
    };
  }

  return { buildSpec };
});
