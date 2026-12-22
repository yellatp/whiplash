(function () {
  'use strict';

  const project = window.WH_PROJECT || { name: 'whiplash', tagline: '' };
  const studio = window.WH_STUDIO || 'ui';
  const catalog = window.WH_CATALOG || { dimensions: [], defaults: {}, rules: [] };
  const schema = window.WH_SCHEMA || {};
  const WH = window.WH;
  const e = WH.escapeHtml;
  const app = document.getElementById('app');

  let state = WH.createState(catalog, studio);
  let compareValues = null;
  let importMessage = '';
  const createdAt = new Date().toISOString();
  let matrixMode = false;
  let activeScreenId = ((state.custom.screens || [])[0] || {}).id || '';
  let view = studio === 'ui' ? 'design' : studio === 'flow' ? 'flow' : 'storage';

  const VIEWS = {
    flow: [
      ['flow', 'Flow'],
      ['screens', 'Screens'],
      ['features', 'Feature map'],
      ['roles', 'Roles'],
    ],
    data: [
      ['storage', 'Storage choice'],
      ['entities', 'Entities'],
      ['er', 'ER diagram'],
      ['relations', 'Relations'],
      ['access', 'Access patterns'],
      ['api', 'API surface'],
      ['nonfunctional', 'Non-functional'],
    ],
  };

  function getPath(obj, path) {
    return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
  }

  function setPath(obj, path, value) {
    const parts = path.split('.');
    let cursor = obj;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const key = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
      if (cursor[key] === undefined) cursor[key] = {};
      cursor = cursor[key];
    }
    const last = parts[parts.length - 1];
    cursor[/^\d+$/.test(last) ? Number(last) : last] = value;
    return obj;
  }

  function currentSpec() {
    return WH.buildSpec(studio, state, catalog, { now: createdAt });
  }

  function dimension(id) {
    return (catalog.dimensions || []).find((dim) => dim.id === id) || null;
  }

  function optionLabel(field, optionId) {
    const dim = dimension(field);
    const opt = dim && (dim.options || []).find((item) => item.id === optionId);
    return opt ? opt.label : optionId;
  }

  function vocabAttrs(label, definition, tags) {
    const tagText = Array.isArray(tags) && tags.length ? ` Tags: ${tags.join(', ')}.` : '';
    return `data-vocab-label="${e(label)}" data-vocab-definition="${e(definition || '')}" data-vocab-tags="${e(tagText)}"`;
  }

  function tile(dim, option, opts) {
    const selected = opts.selected;
    const action = opts.action || 'set';
    const fieldAttr = opts.field ? `data-field="${e(opts.field)}"` : '';
    const valueAttr = opts.value !== undefined ? `data-value="${e(opts.value)}"` : `data-value="${e(option.id)}"`;
    const lockBtn = opts.lockable
      ? `<button type="button" class="lock" data-action="lock" data-field="${e(dim.id)}" aria-pressed="${state.locked[dim.id] ? 'true' : 'false'}" aria-label="Lock ${e(dim.label)}">${state.locked[dim.id] ? 'locked' : 'lock'}</button>`
      : '';
    const typeChip = opts.badge ? `<span class="muted">${e(opts.badge)}</span>` : '';
    return `<div class="tile">
      ${lockBtn}
      <button type="button" class="tile-btn" data-action="${action}" ${fieldAttr} ${valueAttr} aria-pressed="${selected ? 'true' : 'false'}" ${opts.extra || ''} style="background:transparent;border:0;padding:0;text-align:left;width:100%;cursor:pointer;display:flex;flex-direction:column;gap:4px" ${vocabAttrs(option.label, option.definition, option.tags)}>
        ${WH.renderPreview(option.preview, option.label)}
        <span class="tile-label">${e(option.label)}</span>
        ${typeChip}
        <span class="tile-def">${e(option.definition || '')}</span>
        ${opts.extraButton || ''}
      </button>
    </div>`;
  }

  function renderSelectionDim(dim) {
    const value = state.values[dim.id];
    return `<div class="dim">
      <div class="dim-head">
        <h3>${e(dim.label)}</h3>
        <button type="button" data-action="lock" data-field="${e(dim.id)}" aria-pressed="${state.locked[dim.id] ? 'true' : 'false'}">${state.locked[dim.id] ? 'Locked' : 'Unlocked'}</button>
      </div>
      <p class="muted">${e(dim.description || '')}</p>
      <div class="tiles" role="group" aria-label="${e(dim.label)}">
        ${(dim.options || []).map((option) => tile(dim, option, { selected: option.id === value, lockable: true })).join('')}
      </div>
    </div>`;
  }

  function renderPaletteDim(dim, action, extraForOption) {
    return `<div class="dim">
      <h3>${e(dim.label)}</h3>
      <p class="muted">${e(dim.description || '')}</p>
      <div class="tiles" role="group" aria-label="${e(dim.label)}">
        ${(dim.options || []).map((option) => tile(dim, option, {
          selected: false,
          action,
          extra: extraForOption ? extraForOption(option) : '',
          badge: option.priority ? `${option.priority} · phase ${option.phase || '-'}` : '',
        })).join('')}
      </div>
    </div>`;
  }

  function styleVars(tokens) {
    const vars = WH.tokensToVars(tokens);
    return Object.entries(vars).map(([key, value]) => `--${key}: ${String(value).replace(/"/g, '')}`).join('; ');
  }

  function renderUiSample(tokens) {
    const c = tokens.contrast;
    return `<div class="sample-app" style="${e(styleVars(tokens))}">
      <nav><strong>Acme</strong><span>Home</span><span>Workspace</span><span style="margin-left:auto">Profile</span></nav>
      <main>
        <h1>${e(optionLabel('artDirection', state.values.artDirection))} workspace</h1>
        <p class="muted">Sample application rendered from the current selections.</p>
        <div class="row"><button class="btn" type="button">Primary action</button><input type="text" value="Input field" aria-label="Sample input"></div>
        <div class="cards">
          <div class="card"><strong>Card one</strong><p class="muted">${e(optionLabel('elevation', state.values.elevation))} surface</p></div>
          <div class="card"><strong>Card two</strong><p class="muted">${e(optionLabel('typography', state.values.typography))}</p></div>
          <div class="card"><strong>Card three</strong><p class="muted">${e(optionLabel('layoutType', state.values.layoutType))}</p></div>
        </div>
      </main>
    </div>
    <p class="muted">Contrast text/surface ${c.textOnSurface}:1 · primary/surface ${c.primaryOnSurface}:1 · text/background ${c.textOnBackground}:1 · WCAG 2.2 AA ${c.wcagAA ? 'pass' : 'fail'} · AAA ${c.wcagAAA ? 'pass' : 'fail'}</p>`;
  }

  function renderUi() {
    const tokens = WH.deriveTokens(state.values, catalog);
    const dims = WH.selectionDimensions(catalog).map(renderSelectionDim).join('');
    const compare = compareValues
      ? `<section class="panel"><h2>Compare directions</h2><div class="compare">
          <div><h3>Current</h3>${renderUiSample(tokens)}</div>
          <div><h3>Alternative</h3>${renderUiSample(WH.deriveTokens(compareValues, catalog))}</div>
        </div><button type="button" data-action="clear-compare">Clear compare</button></section>`
      : '';
    return `<div class="layout">
      <div>
        <section class="panel">
          <h2>Options</h2>
          <div class="row"><button type="button" data-action="shuffle">Shuffle unlocked</button><button type="button" data-action="compare">Compare side by side</button></div>
          <p class="muted">Lock a field to hold it while shuffling. Definitions appear on hover and focus.</p>
          <div id="vocab-panel" class="muted">Focus a tile to read its plain-language definition.</div>
          ${dims}
        </section>
      </div>
      <div>
        <section class="panel"><h2>Live preview</h2>${renderUiSample(tokens)}</section>
        ${compare}
      </div>
    </div>`;
  }

  function renderFlowSvg(custom) {
    const model = WH.flowModel(custom);
    const colWidth = 170;
    const rowHeight = 110;
    const positions = {};
    model.nodes.forEach((node, index) => {
      const col = index % 3;
      const row = Math.floor(index / 3);
      positions[node.id] = { x: 20 + col * colWidth, y: 30 + row * rowHeight, w: 140, h: 62 };
    });
    const height = Math.max(180, (Math.ceil(model.nodes.length / 3) + 1) * rowHeight);
    const width = 560;
    const edges = model.edges.map((edge) => {
      const a = positions[edge.from];
      const b = positions[edge.to];
      if (!a || !b) return '';
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      const label = e([edge.trigger, edge.condition].filter(Boolean).join(' / '));
      return `<path class="edge" d="M ${x1} ${y1} Q ${(x1 + x2) / 2} ${(y1 + y2) / 2 + 18} ${x2} ${y2}"></path>
        <text x="${(x1 + x2) / 2 + 4}" y="${(y1 + y2) / 2}">${label}</text>`;
    }).join('');
    const nodeSvg = model.nodes.map((node) => {
      const p = positions[node.id];
      const cls = node.type === 'error' ? 'nodebox error' : node.type === 'empty' ? 'nodebox empty' : node.type === 'end' ? 'nodebox end' : 'nodebox';
      const fill = node.type === 'end' ? 'var(--accent-ink)' : 'var(--ink)';
      return `<g><rect class="${cls}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${node.type === 'start' || node.type === 'end' ? 6 : 18}"></rect>
        <text x="${p.x + 10}" y="${p.y + 22}" style="fill:${fill};font-weight:600">${e(node.name)}</text>
        <text x="${p.x + 10}" y="${p.y + 38}" style="fill:${fill}">${e(node.type)}</text>
        <text x="${p.x + 10}" y="${p.y + 52}" style="fill:${fill}">${e(node.blocks.join(', ').slice(0, 22))}</text></g>`;
    }).join('');
    return `<svg class="diagram" viewBox="0 0 ${width} ${height}" role="img" aria-label="Flow diagram with ${model.nodes.length} screens and ${model.edges.length} transitions">
      <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor"></path></marker></defs>
      ${edges}${nodeSvg}
    </svg>`;
  }

  function screenSelect(custom, current) {
    return (custom.screens || []).map((screen) => `<option value="${e(screen.id)}" ${screen.id === current ? 'selected' : ''}>${e(screen.name || screen.id)}</option>`).join('');
  }

  function renderFlowEditor(custom) {
    const screenRows = (custom.screens || []).map((screen, index) => `<tr>
      <td><input class="inline-input" data-bind="screens.${index}.name" value="${e(screen.name)}" aria-label="Screen name"></td>
      <td><input class="inline-input" data-bind="screens.${index}.id" value="${e(screen.id)}" aria-label="Screen id"></td>
      <td><select data-bind="screens.${index}.type" aria-label="Screen type">${['start', 'screen', 'end', 'error', 'empty'].map((type) => `<option ${screen.type === type ? 'selected' : ''}>${type}</option>`).join('')}</select></td>
      <td><button type="button" data-action="remove-screen" data-index="${index}">Remove</button></td>
    </tr>`).join('');
    const transitionRows = (custom.transitions || []).map((tr, index) => `<tr>
      <td><select data-bind="transitions.${index}.from" aria-label="From screen">${screenSelect(custom, tr.from)}</select></td>
      <td><select data-bind="transitions.${index}.to" aria-label="To screen">${screenSelect(custom, tr.to)}</select></td>
      <td><input class="inline-input" data-bind="transitions.${index}.trigger" value="${e(tr.trigger)}" aria-label="Trigger"></td>
      <td><input class="inline-input" data-bind="transitions.${index}.condition" value="${e(tr.condition)}" aria-label="Condition"></td>
      <td><button type="button" data-action="remove-transition" data-index="${index}">Remove</button></td>
    </tr>`).join('');
    const featureRows = (custom.features || []).map((feature, index) => `<tr>
      <td><input class="inline-input" data-bind="features.${index}.label" value="${e(feature.label || '')}" aria-label="Feature label"></td>
      <td><input class="inline-input" data-bind="features.${index}.id" value="${e(feature.id || '')}" aria-label="Feature id"></td>
      <td><select data-bind="features.${index}.priority" aria-label="Priority">${['must', 'should', 'could', 'not now'].map((value) => `<option ${feature.priority === value ? 'selected' : ''}>${value}</option>`).join('')}</select></td>
      <td><input class="inline-input" data-bind="features.${index}.phase" value="${e(feature.phase || '')}" aria-label="Phase"></td>
      <td>${(custom.screens || []).map((screen) => `<label class="muted"><input type="checkbox" data-action="toggle-feature-screen" data-index="${index}" data-screen="${e(screen.id)}" ${(feature.screens || []).includes(screen.id) ? 'checked' : ''}> ${e(screen.id)}</label>`).join(' ')}</td>
      <td><button type="button" data-action="remove-feature" data-index="${index}">Remove</button></td>
    </tr>`).join('');
    const roleRows = (custom.roles || []).map((role, index) => `<tr>
      <td><input class="inline-input" data-bind="roles.${index}.id" value="${e(role.id || '')}" aria-label="Role id"></td>
      <td><input class="inline-input" data-bind="roles.${index}.name" value="${e(role.name || '')}" aria-label="Role name"></td>
      <td>${(custom.screens || []).map((screen) => `<label class="muted"><input type="checkbox" data-action="toggle-role-screen" data-index="${index}" data-screen="${e(screen.id)}" ${(role.reach || []).includes(screen.id) ? 'checked' : ''}> ${e(screen.id)}</label>`).join(' ')}</td>
      <td><button type="button" data-action="remove-role" data-index="${index}">Remove</button></td>
    </tr>`).join('');
    return `<section class="panel">
      <h2>Edit flow</h2>
      <h3>Screens</h3>
      <table><thead><tr><th>Name</th><th>Id</th><th>Type</th><th></th></tr></thead><tbody>${screenRows}</tbody></table>
      <button type="button" data-action="add-screen">Add screen</button>
      <h3>Transitions</h3>
      <table><thead><tr><th>From</th><th>To</th><th>Trigger</th><th>Condition</th><th></th></tr></thead><tbody>${transitionRows}</tbody></table>
      <button type="button" data-action="add-transition">Add transition</button>
      <h3>Features</h3>
      <table><thead><tr><th>Label</th><th>Id</th><th>Priority</th><th>Phase</th><th>Screens</th><th></th></tr></thead><tbody>${featureRows}</tbody></table>
      <button type="button" data-action="add-feature">Add feature</button>
      <h3>Roles</h3>
      <table><thead><tr><th>Id</th><th>Name</th><th>Can reach</th><th></th></tr></thead><tbody>${roleRows}</tbody></table>
      <button type="button" data-action="add-role">Add role</button>
    </section>`;
  }

  function renderFlowScreens(custom) {
    const screens = custom.screens || [];
    if (!screens.some((screen) => screen.id === activeScreenId)) {
      activeScreenId = screens[0] ? screens[0].id : '';
    }
    const current = screens.find((screen) => screen.id === activeScreenId) || { blocks: [] };
    const palette = dimension('blocks');
    const blockButtons = palette
      ? (palette.options || []).map((option) => `<button type="button" data-action="add-block" data-block="${e(option.id)}">${e(option.label)}</button>`).join(' ')
      : '';
    const screenTabs = screens.map((screen) => `<button type="button" data-action="select-screen" data-screen="${e(screen.id)}" aria-pressed="${screen.id === activeScreenId ? 'true' : 'false'}">${e(screen.name || screen.id)}</button>`).join(' ');
    return `<section class="panel"><h2>Screens</h2>
      <div class="tabs">${screenTabs}</div>
      <div class="row"><span class="muted">Block palette:</span> ${blockButtons}</div>
      <div class="wf" style="margin-top:10px">
        ${(current.blocks || []).map((block, index) => `<div class="wf-block">${e(block)} <button type="button" data-action="remove-block" data-index="${index}" aria-label="Remove ${e(block)}">x</button></div>`).join('') || '<p class="muted">No blocks yet. Add from the palette.</p>'}
      </div>
    </section>`;
  }

  function renderFlowFeatures(custom) {
    const features = custom.features || [];
    const screens = (custom.screens || []).map((screen) => screen.id);
    const matrix = WH.featureScreenMatrix(features, screens);
    const tableRows = features.map((feature) => `<tr><td>${e(feature.label || feature.id)}</td><td>${e(feature.priority || '')}</td><td>${e(feature.phase || '')}</td><td>${e((feature.screens || []).join(', '))}</td></tr>`).join('');
    const matrixHead = `<tr><th>Feature</th>${matrix.columns.map((col) => `<th>${e(col)}</th>`).join('')}</tr>`;
    const matrixRows = matrix.rows.map((row) => `<tr><td>${e(row.label)} (${e(row.priority)})</td>${row.cells.map((cell) => `<td>${cell ? 'yes' : '-'}</td>`).join('')}</tr>`).join('');
    return `<section class="panel"><h2>Feature map</h2>
      <div class="tabs">
        <button type="button" data-action="matrix-mode" data-mode="list" aria-pressed="${!matrixMode}">Feature map</button>
        <button type="button" data-action="matrix-mode" data-mode="matrix" aria-pressed="${matrixMode}">Features x screens</button>
      </div>
      ${matrixMode
        ? `<table><thead>${matrixHead}</thead><tbody>${matrixRows}</tbody></table>`
        : `<table><thead><tr><th>Feature</th><th>Priority</th><th>Phase</th><th>Screens</th></tr></thead><tbody>${tableRows}</tbody></table>`}
    </section>`;
  }

  function renderFlowRoles(custom) {
    const roles = custom.roles || [];
    const rows = roles.map((role) => `<tr><td>${e(role.name || role.id)}</td><td>${e((role.reach || []).join(', '))}</td></tr>`).join('');
    return `<section class="panel"><h2>Roles</h2>
      <p class="muted">Roles and the screens each can reach.</p>
      <table><thead><tr><th>Role</th><th>Can reach</th></tr></thead><tbody>${rows}</tbody></table>
    </section>`;
  }

  function renderFlow() {
    const custom = state.custom;
    const palettes = WH.paletteDimensions(catalog)
      .filter((dim) => dim.id !== 'blocks')
      .map((dim) => {
        const action = dim.id === 'features' ? 'add-catalog-feature' : dim.id === 'roles' ? 'add-catalog-role' : 'add-block';
        return renderPaletteDim(dim, action);
      }).join('');
    const tabs = VIEWS.flow.map(([id, label]) => `<button type="button" data-action="view" data-view="${id}" aria-pressed="${view === id}">${e(label)}</button>`).join('');
    let body = '';
    if (view === 'flow') body = `<section class="panel"><h2>Flow view</h2>${renderFlowSvg(custom)}</section>`;
    else if (view === 'screens') body = renderFlowScreens(custom);
    else if (view === 'features') body = renderFlowFeatures(custom);
    else body = renderFlowRoles(custom);
    return `<div class="layout">
      <div>
        <section class="panel"><h2>Catalog</h2><p class="muted">Pick from the palette or edit the tables below.</p>${palettes}</section>
        ${renderFlowEditor(custom)}
      </div>
      <div>
        <div class="tabs" role="tablist" aria-label="Flow views">${tabs}</div>
        ${body}
      </div>
    </div>`;
  }

  function renderDataStorage(custom) {
    const dim = dimension('storage');
    const tiles = dim
      ? (dim.options || []).map((option) => tile(dim, option, {
          selected: custom.storage === option.id,
          action: 'set-storage',
        })).join('')
      : '';
    const rec = WH.recommendStorage(custom, catalog);
    return `<section class="panel"><h2>Storage choice</h2>
      <p class="muted">Each tile states plain-language strengths and costs. Engine names are examples, not endorsements.</p>
      <div class="tiles">${tiles}</div>
      <h3>Recommendation</h3>
      <p><strong>${e(optionLabel('storage', rec.storage))}</strong> · rule <code>${e(rec.rule_id)}</code> · heuristic label: <strong>${rec.heuristic ? 'heuristic' : 'deterministic'}</strong></p>
      <p class="muted">Rationale: ${e(rec.rationale)}</p>
      <p class="muted">Matched access patterns: ${e(rec.matched_patterns)}. Catalog rules pick the storage; the recommendation is labeled heuristic.</p>
    </section>`;
  }

  function renderDataEntities(custom) {
    const typeDim = dimension('fieldTypes');
    const typeOptions = typeDim ? typeDim.options.map((option) => option.id) : ['uuid', 'text', 'integer', 'decimal', 'boolean', 'timestamp', 'json'];
    const entities = (custom.entities || []).map((entity, ei) => {
      const fields = (entity.fields || []).map((field, fi) => `<tr>
        <td><input class="inline-input" data-bind="entities.${ei}.fields.${fi}.name" value="${e(field.name)}" aria-label="Field name"></td>
        <td><select data-bind="entities.${ei}.fields.${fi}.type" aria-label="Field type">${typeOptions.map((type) => `<option ${field.type === type ? 'selected' : ''}>${e(type)}</option>`).join('')}</select></td>
        <td><input type="checkbox" data-bind="entities.${ei}.fields.${fi}.required" ${field.required ? 'checked' : ''} aria-label="Required"></td>
        <td><input type="checkbox" data-bind="entities.${ei}.fields.${fi}.unique" ${field.unique ? 'checked' : ''} aria-label="Unique"></td>
        <td><input type="checkbox" data-bind="entities.${ei}.fields.${fi}.pii" ${field.pii ? 'checked' : ''} aria-label="PII"></td>
        <td><button type="button" data-action="remove-field" data-entity="${ei}" data-field="${fi}">Remove</button></td>
      </tr>`).join('');
      return `<div class="panel" style="margin-bottom:10px">
        <div class="row"><label>Entity name <input class="inline-input" data-bind="entities.${ei}.name" value="${e(entity.name || '')}" aria-label="Entity name"></label>
        <label>Entity id <input class="inline-input" data-bind="entities.${ei}.id" value="${e(entity.id || '')}" aria-label="Entity id"></label>
        <button type="button" data-action="remove-entity" data-index="${ei}">Remove entity</button></div>
        <table class="field-table"><thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Unique</th><th>PII</th><th></th></tr></thead><tbody>${fields}</tbody></table>
        <button type="button" data-action="add-field" data-index="${ei}">Add field</button>
      </div>`;
    }).join('');
    return `<section class="panel"><h2>Entities</h2>
      <p class="muted">Table editor for entities and fields. PII flags feed privacy rules in analytics and audit skills.</p>
      ${entities || '<p class="muted">No entities yet.</p>'}
      <button type="button" data-action="add-entity">Add entity</button>
    </section>`;
  }

  function renderDataEr(custom) {
    const layout = WH.erLayout(custom.entities || []);
    const height = Math.max(160, Math.max(0, ...layout.map((item) => item.y + item.height)) + 20);
    const boxes = layout.map((item) => `<g>
      <rect class="nodebox" x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}" rx="8"></rect>
      <text x="${item.x + 10}" y="${item.y + 20}" style="font-weight:700">${e(item.name)}</text>
      ${item.fields.slice(0, 6).map((field, index) => `<text x="${item.x + 10}" y="${item.y + 38 + index * 13}">${e(field.name)}: ${e(field.type)}${field.unique ? ' (u)' : ''}${field.pii ? ' (pii)' : ''}</text>`).join('')}
    </g>`).join('');
    const byId = Object.fromEntries(layout.map((item) => [item.id, item]));
    const links = (custom.relations || []).map((rel) => {
      const a = byId[rel.from];
      const b = byId[rel.to];
      if (!a || !b) return '';
      return `<line class="edge" x1="${a.x + a.width / 2}" y1="${a.y + a.height / 2}" x2="${b.x + b.width / 2}" y2="${b.y + b.height / 2}"></line>
        <text x="${(a.x + b.x) / 2 + 100}" y="${(a.y + b.y) / 2 + 58}">${e(rel.kind)}</text>`;
    }).join('');
    return `<section class="panel"><h2>ER diagram</h2>
      <svg class="diagram" viewBox="0 0 680 ${height}" role="img" aria-label="Entity relationship diagram for ${layout.length} entities">${links}${boxes}</svg>
    </section>`;
  }

  function renderDataRelations(custom) {
    const entities = custom.entities || [];
    const options = (selected) => entities.map((entity) => `<option value="${e(entity.id)}" ${entity.id === selected ? 'selected' : ''}>${e(entity.name || entity.id)}</option>`).join('');
    const rows = (custom.relations || []).map((rel, index) => `<tr>
      <td><select data-bind="relations.${index}.from" aria-label="From entity">${options(rel.from)}</select></td>
      <td><select data-bind="relations.${index}.to" aria-label="To entity">${options(rel.to)}</select></td>
      <td><select data-bind="relations.${index}.kind" aria-label="Relation kind">${['one-to-one', 'one-to-many', 'many-to-many'].map((kind) => `<option ${rel.kind === kind ? 'selected' : ''}>${kind}</option>`).join('')}</select></td>
      <td><select data-bind="relations.${index}.owning" aria-label="Owning side">${['from', 'to'].map((side) => `<option ${rel.owning === side ? 'selected' : ''}>${side}</option>`).join('')}</select></td>
      <td><button type="button" data-action="remove-relation" data-index="${index}">Remove</button></td>
    </tr>`).join('');
    return `<section class="panel"><h2>Relations</h2>
      <table><thead><tr><th>From</th><th>To</th><th>Kind</th><th>Owning side</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <button type="button" data-action="add-relation">Add relation</button>
    </section>`;
  }

  function renderDataAccess(custom) {
    const rows = (custom.accessPatterns || []).map((pattern, index) => `<tr>
      <td><input class="inline-input" data-bind="accessPatterns.${index}.name" value="${e(pattern.name || '')}" aria-label="Access pattern"></td>
      <td><select data-bind="accessPatterns.${index}.kind" aria-label="Read or write">${['read', 'write'].map((kind) => `<option ${pattern.kind === kind ? 'selected' : ''}>${kind}</option>`).join('')}</select></td>
      <td><select data-bind="accessPatterns.${index}.frequency" aria-label="Frequency">${['high', 'medium', 'low'].map((freq) => `<option ${pattern.frequency === freq ? 'selected' : ''}>${freq}</option>`).join('')}</select></td>
      <td><button type="button" data-action="remove-pattern" data-index="${index}">Remove</button></td>
    </tr>`).join('');
    return `<section class="panel"><h2>Access patterns</h2>
      <p class="muted">Access patterns decide storage fit through catalog rules.</p>
      <table><thead><tr><th>Pattern</th><th>Kind</th><th>Frequency</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <button type="button" data-action="add-pattern">Add access pattern</button>
    </section>`;
  }

  function renderDataApi(custom) {
    const surface = WH.deriveApiSurface(custom);
    const rows = surface.endpoints.map((endpoint) => `<tr><td>${e(endpoint.method)}</td><td><code>${e(endpoint.path)}</code></td><td>${e(endpoint.label)}</td></tr>`).join('');
    return `<section class="panel"><h2>API surface</h2>
      <label class="label" for="api-style">Style</label>
      <select id="api-style" data-bind="apiStyle">${['REST', 'GraphQL', 'RPC', 'events'].map((style) => `<option ${custom.apiStyle === style ? 'selected' : ''}>${style}</option>`).join('')}</select>
      <p class="msg"><strong>Heuristic label: ${surface.heuristic ? 'heuristic' : 'deterministic'}</strong>. ${e(surface.rationale)}</p>
      <table><thead><tr><th>Method</th><th>Path / field</th><th>Purpose</th></tr></thead><tbody>${rows}</tbody></table>
    </section>`;
  }

  function renderDataNonFunctional(custom) {
    const nfr = custom.nonFunctional || {};
    const select = (path, label, values) => `<label class="label" for="nfr-${path}">${label}</label><select id="nfr-${path}" data-bind="nonFunctional.${path}">${values.map((value) => `<option ${nfr[path] === value ? 'selected' : ''}>${e(value)}</option>`).join('')}</select>`;
    const text = (path, label) => `<label class="label" for="nfr-${path}">${label}</label><input class="inline-input" id="nfr-${path}" data-bind="nonFunctional.${path}" value="${e(nfr[path] || '')}">`;
    return `<section class="panel"><h2>Non-functional</h2>
      <div class="board">
        <div>${select('consistency', 'Consistency', ['strong', 'eventual'])}${select('multiTenancy', 'Multi-tenancy', ['single', 'multi'])}${select('authModel', 'Auth model', ['sessions', 'tokens', 'OAuth'])}</div>
        <div>${text('scale', 'Expected scale')}${text('retention', 'Retention')}${text('backup', 'Backup')}</div>
        <div>${text('caching', 'Caching')}${text('fileStorage', 'File storage')}${text('migration', 'Migration approach')}</div>
      </div>
    </section>`;
  }

  function renderDataPreview(custom) {
    const rec = WH.recommendStorage(custom, catalog);
    const surface = WH.deriveApiSurface(custom);
    return `<section class="panel"><h2>Live preview</h2>
      <p><strong>Storage:</strong> ${e(optionLabel('storage', custom.storage || rec.storage))} <span class="muted">(catalog rule ${e(rec.rule_id)}; heuristic)</span></p>
      <p><strong>Entities:</strong> ${e((custom.entities || []).map((entity) => entity.name || entity.id).join(', ') || 'none')}</p>
      <p><strong>API:</strong> ${e(custom.apiStyle || 'REST')} · ${e(surface.endpoints.length)} derived endpoint(s) <span class="muted">(heuristic)</span></p>
    </section>`;
  }

  function renderData() {
    const custom = state.custom;
    const tabs = VIEWS.data.map(([id, label]) => `<button type="button" data-action="view" data-view="${id}" aria-pressed="${view === id}">${e(label)}</button>`).join('');
    let body = '';
    if (view === 'storage') body = renderDataStorage(custom);
    else if (view === 'entities') body = renderDataEntities(custom);
    else if (view === 'er') body = renderDataEr(custom);
    else if (view === 'relations') body = renderDataRelations(custom);
    else if (view === 'access') body = renderDataAccess(custom);
    else if (view === 'api') body = renderDataApi(custom);
    else body = renderDataNonFunctional(custom);
    return `<div class="layout">
      <div>${renderDataPreview(custom)}</div>
      <div>
        <div class="tabs" role="tablist" aria-label="Data views">${tabs}</div>
        ${body}
      </div>
    </div>`;
  }

  function renderFooter() {
    let spec;
    try {
      spec = currentSpec();
    } catch (error) {
      spec = { error: String(error) };
    }
    const errors = WH.validateSchema(schema, spec);
    const status = errors.length === 0
      ? `<p class="msg good">Valid against the ${e(studio)} spec schema.</p>`
      : `<p class="msg bad">Schema errors: ${e(errors.join('; '))}</p>`;
    const css = studio === 'ui' ? WH.toCssVariables(spec.tokens || {}) : '';
    return `<section class="panel" id="export-panel">
      <h2>Export</h2>
      <p class="muted">Save the JSON into <code>${e((project && project.specs_dir) || '.whiplash/specs')}/${e(studio)}-spec.json</code>. Everything runs offline in this file.</p>
      ${status}
      ${importMessage ? `<p class="msg">${e(importMessage)}</p>` : ''}
      <div class="row">
        <button type="button" data-action="copy">Copy JSON</button>
        <button type="button" data-action="download">Download ${e(studio)}-spec.json</button>
        ${studio === 'ui' ? '<button type="button" data-action="download-css">Download tokens.css</button>' : ''}
        <label>Import spec <input type="file" id="import-file" accept="application/json,.json"></label>
      </div>
      <label class="label" for="export-json">Spec JSON (selectable fallback when clipboard is unavailable)</label>
      <textarea id="export-json" readonly aria-label="Exported spec JSON">${e(JSON.stringify(spec, null, 2))}</textarea>
      ${studio === 'ui' ? `<label class="label" for="export-css">tokens.css (optional)</label><textarea id="export-css" readonly aria-label="Tokens CSS">${e(css)}</textarea>` : ''}
    </section>`;
  }

  function render() {
    const title = studio === 'ui' ? 'UI design studio' : studio === 'flow' ? 'Flow design studio' : 'Data design studio';
    let main = '';
    if (studio === 'ui') main = renderUi();
    else if (studio === 'flow') main = renderFlow();
    else main = renderData();
    app.innerHTML = `<header class="top">
        <div><h1>${e(title)}</h1><div class="project-tag">${e(project.name || 'whiplash')} · ${e(project.tagline || '')}</div></div>
        <span class="spacer"></span>
        <button type="button" data-action="theme">Toggle theme</button>
      </header>
      ${main}
      <div style="padding:0 18px 40px">${renderFooter()}</div>`;
  }

  function setSpecToState(spec) {
    if (studio === 'ui') {
      for (const dim of WH.selectionDimensions(catalog)) {
        if (spec.selections && Object.prototype.hasOwnProperty.call(spec.selections, dim.id)) {
          state.values[dim.id] = spec.selections[dim.id];
        }
      }
    } else if (spec.selections) {
      const copy = JSON.parse(JSON.stringify(spec.selections));
      delete copy.recommendation;
      state.custom = Object.assign({}, state.custom, copy);
      if (studio === 'flow') {
        activeScreenId = ((state.custom.screens || [])[0] || {}).id || '';
      }
    }
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  app.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'set') {
      WH.setValue(state, catalog, target.dataset.field, target.dataset.value);
    } else if (action === 'lock') {
      WH.toggleLock(state, target.dataset.field);
    } else if (action === 'shuffle') {
      state = WH.shuffleState(state, catalog);
      compareValues = null;
    } else if (action === 'compare') {
      const next = WH.shuffleState(state, catalog);
      compareValues = next.values;
    } else if (action === 'clear-compare') {
      compareValues = null;
    } else if (action === 'theme') {
      const root = document.documentElement;
      const current = root.dataset.theme || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      root.dataset.theme = current === 'dark' ? 'light' : 'dark';
    } else if (action === 'view') {
      view = target.dataset.view;
    } else if (action === 'matrix-mode') {
      matrixMode = target.dataset.mode === 'matrix';
    } else if (action === 'copy') {
      const text = document.getElementById('export-json').value;
      const fallback = () => {
        const area = document.getElementById('export-json');
        area.focus();
        area.select();
        importMessage = 'Clipboard API unavailable here. The JSON is selected in the textarea; copy it manually.';
        render();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          importMessage = 'JSON copied to clipboard.';
          render();
        }).catch(fallback);
      } else {
        fallback();
      }
    } else if (action === 'download') {
      download(`${studio}-spec.json`, JSON.stringify(currentSpec(), null, 2), 'application/json');
    } else if (action === 'download-css') {
      download('tokens.css', WH.toCssVariables(currentSpec().tokens || {}), 'text/css');
    } else if (action === 'set-storage') {
      state.custom.storage = target.dataset.value;
    } else if (action === 'select-screen') {
      activeScreenId = target.dataset.screen;
    } else if (action === 'add-block') {
      const screen = (state.custom.screens || []).find((item) => item.id === activeScreenId);
      if (screen) {
        screen.blocks = screen.blocks || [];
        screen.blocks.push(target.dataset.block);
      }
    } else if (action === 'remove-block') {
      const screen = (state.custom.screens || []).find((item) => item.id === activeScreenId);
      if (screen) screen.blocks.splice(Number(target.dataset.index), 1);
    } else if (action === 'add-screen') {
      const n = (state.custom.screens || []).length + 1;
      state.custom.screens = state.custom.screens || [];
      state.custom.screens.push({ id: `screen-${n}`, name: `Screen ${n}`, type: 'screen', blocks: ['header'] });
      activeScreenId = `screen-${n}`;
    } else if (action === 'remove-screen') {
      state.custom.screens.splice(Number(target.dataset.index), 1);
    } else if (action === 'add-transition') {
      const first = ((state.custom.screens || [])[0] || {}).id || '';
      const second = ((state.custom.screens || [])[1] || {}).id || first;
      state.custom.transitions = state.custom.transitions || [];
      state.custom.transitions.push({ from: first, to: second, trigger: 'continue', condition: '' });
    } else if (action === 'remove-transition') {
      state.custom.transitions.splice(Number(target.dataset.index), 1);
    } else if (action === 'add-feature') {
      const n = (state.custom.features || []).length + 1;
      state.custom.features = state.custom.features || [];
      state.custom.features.push({ id: `feature-${n}`, label: `Feature ${n}`, priority: 'should', phase: '1', screens: [] });
    } else if (action === 'remove-feature') {
      state.custom.features.splice(Number(target.dataset.index), 1);
    } else if (action === 'add-role') {
      const n = (state.custom.roles || []).length + 1;
      state.custom.roles = state.custom.roles || [];
      state.custom.roles.push({ id: `role-${n}`, name: `Role ${n}`, reach: [] });
    } else if (action === 'remove-role') {
      state.custom.roles.splice(Number(target.dataset.index), 1);
    } else if (action === 'add-catalog-feature') {
      const dim = dimension('features');
      const opt = dim && dim.options.find((item) => item.id === target.dataset.value);
      if (opt) {
        state.custom.features = state.custom.features || [];
        if (!state.custom.features.some((f) => f.id === opt.id)) {
          state.custom.features.push({ id: opt.id, label: opt.label, priority: 'should', phase: '1', screens: [] });
        }
      }
    } else if (action === 'add-catalog-role') {
      const dim = dimension('roles');
      const opt = dim && dim.options.find((item) => item.id === target.dataset.value);
      if (opt) {
        state.custom.roles = state.custom.roles || [];
        if (!state.custom.roles.some((r) => r.id === opt.id)) {
          state.custom.roles.push({ id: opt.id, name: opt.label, reach: [] });
        }
      }
    } else if (action === 'toggle-feature-screen') {
      const feature = state.custom.features[Number(target.dataset.index)];
      const set = new Set(feature.screens || []);
      if (target.checked) set.add(target.dataset.screen); else set.delete(target.dataset.screen);
      feature.screens = [...set];
    } else if (action === 'toggle-role-screen') {
      const role = state.custom.roles[Number(target.dataset.index)];
      const set = new Set(role.reach || []);
      if (target.checked) set.add(target.dataset.screen); else set.delete(target.dataset.screen);
      role.reach = [...set];
    } else if (action === 'add-entity') {
      const n = (state.custom.entities || []).length + 1;
      state.custom.entities = state.custom.entities || [];
      state.custom.entities.push({ id: `entity-${n}`, name: `Entity ${n}`, fields: [{ name: 'id', type: 'uuid', required: true, unique: true, pii: false }] });
    } else if (action === 'remove-entity') {
      state.custom.entities.splice(Number(target.dataset.index), 1);
    } else if (action === 'add-field') {
      state.custom.entities[Number(target.dataset.index)].fields.push({ name: 'field', type: 'text', required: false, unique: false, pii: false });
    } else if (action === 'remove-field') {
      state.custom.entities[Number(target.dataset.entity)].fields.splice(Number(target.dataset.field), 1);
    } else if (action === 'add-relation') {
      const a = ((state.custom.entities || [])[0] || {}).id || 'entity-1';
      const b = ((state.custom.entities || [])[1] || {}).id || a;
      state.custom.relations = state.custom.relations || [];
      state.custom.relations.push({ from: a, to: b, kind: 'one-to-many', owning: 'to' });
    } else if (action === 'remove-relation') {
      state.custom.relations.splice(Number(target.dataset.index), 1);
    } else if (action === 'add-pattern') {
      state.custom.accessPatterns = state.custom.accessPatterns || [];
      state.custom.accessPatterns.push({ name: 'new pattern', kind: 'read', frequency: 'medium' });
    } else if (action === 'remove-pattern') {
      state.custom.accessPatterns.splice(Number(target.dataset.index), 1);
    }
    render();
  });

  app.addEventListener('change', (event) => {
    const target = event.target;
    if (target.id === 'import-file') {
      const file = target.files && target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          const errors = WH.validateSchema(schema, parsed);
          if (errors.length > 0) {
            importMessage = `Import rejected: ${errors.join('; ')}`;
          } else {
            setSpecToState(parsed);
            importMessage = 'Spec imported. Continue editing.';
          }
        } catch (error) {
          importMessage = `Import failed: ${error.message}`;
        }
        render();
      };
      reader.readAsText(file);
      return;
    }
    if (target.dataset && target.dataset.bind) {
      const value = target.type === 'checkbox' ? target.checked : target.value;
      setPath(state.custom, target.dataset.bind, value);
      render();
    }
  });

  function showVocab(event) {
    const target = event.target.closest ? event.target.closest('[data-vocab-label]') : null;
    const panel = document.getElementById('vocab-panel');
    if (!target || !panel) return;
    panel.textContent = `${target.dataset.vocabLabel}: ${target.dataset.vocabDefinition}${target.dataset.vocabTags || ''}`;
  }
  app.addEventListener('mouseover', showVocab);
  app.addEventListener('focusin', showVocab);

  render();
})();
