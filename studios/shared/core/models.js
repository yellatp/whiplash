(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory();
  root.FK = Object.assign(root.FK || {}, api);
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function normalizeList(value) {
    return Array.isArray(value) ? value : [];
  }

  function pluralize(name) {
    const base = String(name || 'item').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (base.endsWith('s')) return base;
    if (base.endsWith('y')) return `${base.slice(0, -1)}ies`;
    return `${base}s`;
  }

  function recommendStorage(selections, catalog) {
    const rules = normalizeList(catalog && catalog.rules);
    const patterns = normalizeList(selections && selections.accessPatterns);
    let best = null;
    let bestScore = -1;
    let bestMatched = 0;
    rules.forEach((rule, index) => {
      const when = rule.when || {};
      const matched = patterns.filter((pattern) => {
        if (when.kind && pattern.kind !== when.kind) return false;
        if (when.frequency && pattern.frequency !== when.frequency) return false;
        if (when.entity && String(pattern.name || '').toLowerCase().indexOf(String(when.entity).toLowerCase()) === -1) return false;
        return true;
      }).length;
      if (matched > bestScore || (matched === bestScore && best && index < (best._index || 0))) {
        best = Object.assign({}, rule, { _index: index });
        bestScore = matched;
        bestMatched = matched;
      }
    });
    if (!best) {
      return {
        storage: 'relational',
        rule_id: 'fallback-relational',
        rationale: 'Fallback rule: no catalog rule matched, so related entities default to relational storage.',
        heuristic: true,
        matched_patterns: 0,
      };
    }
    return {
      storage: best.recommend,
      rule_id: best.id,
      rationale: best.rationale,
      heuristic: true,
      matched_patterns: bestMatched,
    };
  }

  function uniqueScreens(features) {
    const set = new Set();
    for (const feature of normalizeList(features)) {
      for (const screen of normalizeList(feature.screens)) set.add(screen);
    }
    return [...set].sort();
  }

  function featureScreenMatrix(features, screens) {
    const columns = normalizeList(screens);
    const rows = normalizeList(features).map((feature) => ({
      id: feature.id,
      label: feature.label || feature.id,
      priority: feature.priority || 'could',
      phase: feature.phase || '',
      cells: columns.map((screen) => normalizeList(feature.screens).includes(screen)),
    }));
    return { columns, rows };
  }

  function flowModel(selections) {
    const screens = normalizeList(selections && selections.screens);
    const transitions = normalizeList(selections && selections.transitions);
    const nodes = screens.map((screen, index) => ({
      id: screen.id,
      name: screen.name || screen.id,
      type: screen.type || 'screen',
      blocks: normalizeList(screen.blocks),
      index,
    }));
    const edges = transitions.map((transition) => ({
      from: transition.from,
      to: transition.to,
      trigger: transition.trigger || '',
      condition: transition.condition || '',
    }));
    return { nodes, edges };
  }

  function deriveApiSurface(selections) {
    const style = (selections && selections.apiStyle) || 'REST';
    const entities = normalizeList(selections && selections.entities);
    const endpoints = [];
    for (const entity of entities) {
      const id = entity.id || 'entity';
      const resource = pluralize(id);
      if (style === 'REST') {
        endpoints.push({ method: 'GET', path: `/${resource}`, label: `List ${resource}` });
        endpoints.push({ method: 'GET', path: `/${resource}/:id`, label: `Read ${id}` });
        endpoints.push({ method: 'POST', path: `/${resource}`, label: `Create ${id}` });
        endpoints.push({ method: 'PATCH', path: `/${resource}/:id`, label: `Update ${id}` });
        endpoints.push({ method: 'DELETE', path: `/${resource}/:id`, label: `Delete ${id}` });
      } else if (style === 'GraphQL') {
        endpoints.push({ method: 'QUERY', path: resource, label: `Query ${resource}` });
        endpoints.push({ method: 'QUERY', path: `${id}(id: ID!)`, label: `Query ${id}` });
        endpoints.push({ method: 'MUTATION', path: `create${id}`, label: `Create ${id}` });
        endpoints.push({ method: 'MUTATION', path: `update${id}`, label: `Update ${id}` });
        endpoints.push({ method: 'MUTATION', path: `delete${id}`, label: `Delete ${id}` });
      } else if (style === 'RPC') {
        endpoints.push({ method: 'RPC', path: `list${id}`, label: `List ${resource}` });
        endpoints.push({ method: 'RPC', path: `get${id}`, label: `Read ${id}` });
        endpoints.push({ method: 'RPC', path: `create${id}`, label: `Create ${id}` });
        endpoints.push({ method: 'RPC', path: `update${id}`, label: `Update ${id}` });
        endpoints.push({ method: 'RPC', path: `delete${id}`, label: `Delete ${id}` });
      } else {
        endpoints.push({ method: 'EVENT', path: `${id}.created`, label: `Publish ${id} created` });
        endpoints.push({ method: 'EVENT', path: `${id}.updated`, label: `Publish ${id} updated` });
        endpoints.push({ method: 'EVENT', path: `${id}.deleted`, label: `Publish ${id} deleted` });
      }
    }
    return {
      style,
      heuristic: true,
      rationale: 'Heuristic: derived from entity names and access patterns. Review before implementation.',
      endpoints,
    };
  }

  function erLayout(entities) {
    const list = normalizeList(entities);
    const columns = Math.max(1, Math.ceil(Math.sqrt(list.length)));
    const width = 190;
    const height = 120;
    return list.map((entity, index) => ({
      id: entity.id,
      name: entity.name || entity.id,
      fields: normalizeList(entity.fields),
      x: 20 + (index % columns) * (width + 40),
      y: 20 + Math.floor(index / columns) * (height + 50),
      width,
      height,
    }));
  }

  return {
    pluralize,
    recommendStorage,
    uniqueScreens,
    featureScreenMatrix,
    flowModel,
    deriveApiSurface,
    erLayout,
  };
});
