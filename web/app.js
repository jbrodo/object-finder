import { canViewWater, changeText, formatAmount, formatDate, isPublicKey, KIND_LABELS, KIND_NAMES, seasonSummary, sortRows, sourceRef, userMessage } from './domain.js';
import { createReview } from './review.js';
import { canReview, draftCount } from './review-domain.js';
import { createPermissions } from './permissions.js';
import { createInventory } from './inventory-analytics.js';
import { buildingRows, createBuildings } from './buildings.js';
import { mountSiteView, parseSiteModel, unitsOfBlock } from './site-model.js';
import { createObjects } from './objects.js';

const $ = id => document.getElementById(id);
const WATER = 'Consumi d’acqua';
const sections = new Map(); // project id → section chosen in this session
const state = { sort: { key: 'period', dir: 'desc' }, token: null, user: null, projects: [], buildings: [], features: [], grants: [], memberships: [], rows: [], units: [], sourceRows: [], imports: [], generation: 0 };
const review = createReview({ root: $('review-panel'), context: () => ({ projectId: $('project').value, projectName: state.projects.find(p => p.id === $('project').value)?.name ?? '', buildingId: $('building').value, buildingName: state.buildings.find(b => b.id === $('building').value)?.name ?? '',
  userId: state.user.id, grants: state.grants }), allRows, request, uploadDocument, downloadDocument, close: () => {
    $('review-panel').hidden = true; $('dashboard-main').hidden = false; $('product-label').textContent = WATER; run(loadConsumption);
  } });
const permissions = createPermissions({ root: $('permissions-panel'), request, allRows, context: () => ({ projectId: $('project').value,
  projectName: state.projects.find(p => p.id === $('project').value)?.name ?? '', userId: state.user.id, backLabel: HEADINGS[currentMode][0] }),
  close: () => { $('permissions-panel').hidden = true; $('dashboard-main').hidden = false; run(loadProjects); } });
const inventoryHome = createInventory({ root: $('inventory-home'), controls: $('inventory-filters'), context: () => ({ projectId: $('project').value }), allRows, close() {}, embedded: true });
const objectsHome = createObjects({ root: $('objects-home'), controls: $('objects-filters'), context: () => ({ projectId: $('project').value }), allRows,
  onPage: open => $('dashboard-main').classList?.toggle('object-open', open),
  downloadPhoto: async path => new Blob([await (await storageRequest(`/storage/v1/object/authenticated/object-photos/${path.split('/').map(encodeURIComponent).join('/')}`)).arrayBuffer()]) });
const buildingManager = createBuildings({ root: $('buildings-panel'), context: () => ({ projectId: $('project').value, projectName: state.projects.find(p => p.id === $('project').value)?.name ?? '', backLabel: HEADINGS[currentMode][0] }), allRows, request,
  close: () => { $('buildings-panel').hidden = true; $('dashboard-main').hidden = false; run(loadBuildings); } });
let config;
try { config = await import('./config.js'); } catch { config = null; }

function notify(message = '') { $('notice').textContent = message; $('notice').hidden = !message; }
function showAuth(signedIn) {
  $('login-panel').hidden = signedIn; $('dashboard').hidden = !signedIn; $('logout').hidden = !signedIn;
  $('account').textContent = signedIn ? state.user?.email || '' : '';
}
function setEmpty(title, message, action) {
  const box = document.createElement('div'); box.className = 'empty';
  const heading = document.createElement('strong'); heading.textContent = title;
  const description = document.createElement('span'); description.textContent = message;
  box.append(heading, description);
  if (action) { const button = document.createElement('button'); button.className = 'button text empty-action'; button.textContent = action.label; button.addEventListener('click', action.run); box.append(button); }
  $('results').replaceChildren(box); $('count').textContent = ''; $('scroll-hint').hidden = true;
}
function populate(select, entries, emptyLabel) {
  select.replaceChildren();
  if (!entries.length) { const option = new Option(emptyLabel, ''); select.add(option); select.disabled = true; return; }
  for (const entry of entries) select.add(new Option(entry.name, entry.id));
  select.disabled = false;
}
function setFiltersReady(ready) { for (const id of ['kind', 'unit', 'period']) $(id).disabled = !ready; }
function clearConsumption() {
  state.rows = []; state.units = []; state.sourceRows = []; state.imports = []; state.blockUnits = null; state.block = null; state.siteModel = null; state.siteView = null; state.draftText = '';
  $('selection').replaceChildren(); $('selection').hidden = true;
  $('season-summary').replaceChildren(); $('season-summary').hidden = true;
  $('site-view').replaceChildren(); $('site-view').hidden = true;
  $('water-chart').replaceChildren(); $('water-chart').hidden = true;
  $('kind').value = 'all'; populate($('unit'), [], 'Tutti'); populate($('period'), [], 'Tutti'); setFiltersReady(false);
}
function validConfig() {
  try {
    const url = new URL(config?.supabaseUrl);
    return (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
      && !url.username && !url.password && !url.search && !url.hash && (url.pathname === '/' || url.pathname === '')
      && isPublicKey(config?.supabaseAnonKey);
  } catch { return false; }
}
async function request(path, options = {}, includeCount = false) {
  const base = config.supabaseUrl.replace(/\/$/, '');
  const response = await fetch(base + path, { ...options, redirect: 'error', headers: {
    apikey: config.supabaseAnonKey, ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...options.headers,
  } });
  if (!response.ok) {
    if (response.status === 401 && state.token) { signOut(); throw new Error('Sessione scaduta. Accedi di nuovo.'); }
    let detail = null; try { detail = await response.json(); } catch { /* no JSON body */ }
    // status and the PostgreSQL error code let panels explain the problem; the message stays generic.
    throw Object.assign(new Error(path.startsWith('/auth/') && (response.status === 401 || response.status === 400)
      ? 'Accesso non riuscito. Controlla email e password.' : 'Non è stato possibile caricare i dati. Riprova.'),
    { status: response.status, code: typeof detail?.code === 'string' ? detail.code : undefined, detail });
  }
  if (response.status === 204) return null; // e.g. RPCs returning void
  const data = await response.json();
  if (!includeCount) return data;
  const count = response.headers.get('content-range')?.match(/\/(\d+)$/);
  if (!count) throw new Error('Impossibile verificare che tutti i dati siano stati caricati.');
  return { data, total: Number(count[1]) };
}
async function storageRequest(path, options = {}) {
  const response = await fetch(config.supabaseUrl.replace(/\/$/, '') + path, { ...options, redirect: 'error', headers: {
    apikey: config.supabaseAnonKey, Authorization: `Bearer ${state.token}`, ...options.headers,
  } });
  if (!response.ok) throw new Error('Documento non disponibile.');
  return response;
}
async function uploadDocument(file, ctx, importId) {
  const allowed = ['image/jpeg', 'image/png', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  if (!allowed.includes(file.type) || file.size < 1 || file.size > 6 * 1024 * 1024) throw new Error('Scegli un JPEG, PNG, PDF o XLSX fino a 6 MB.');
  const id = crypto.randomUUID(); const path = `${ctx.projectId}/${importId}/${id}`;
  const saved = await request('/rest/v1/water_import_documents', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ id, project_id: ctx.projectId, building_id: ctx.buildingId, import_id: importId, storage_path: path, filename: file.name, media_type: file.type }) });
  if (!Array.isArray(saved) || saved.length !== 1) throw new Error('Impossibile registrare il documento.');
  await storageRequest(`/storage/v1/object/water-documents/${path}`, { method: 'POST', headers: { 'Content-Type': file.type, 'x-upsert': 'false' }, body: file });
  return saved[0];
}
async function downloadDocument(doc) {
  const response = await storageRequest(`/storage/v1/object/authenticated/water-documents/${doc.storage_path}`);
  return new Blob([await response.arrayBuffer()], { type: doc.media_type });
}
async function allRows(table, filters = {}) {
  const result = [];
  let offset = 0;
  while (offset < 20000) {
    const query = new URLSearchParams({ ...filters, limit: '500', offset: String(offset) });
    const { data, total } = await request(`/rest/v1/${table}?${query}`, { headers: { Prefer: 'count=exact' } }, true);
    if (!Array.isArray(data)) throw new Error('Risposta del server non valida.');
    result.push(...data); offset += data.length;
    if (offset >= total) return result;
    if (!data.length) throw new Error('Impossibile completare il caricamento dei dati.');
  }
  throw new Error('Questo condominio ha troppi dati da caricare. Seleziona un altro condominio o contatta un amministratore.');
}
function signOut() {
  review.invalidate(); permissions.invalidate(); inventoryHome.invalidate(); objectsHome.invalidate(); buildingManager.invalidate(); $('review-panel').hidden = true; $('permissions-panel').hidden = true; $('buildings-panel').hidden = true; $('dashboard-main').hidden = false; $('open-review').hidden = true;
  state.generation++; Object.assign(state, { token: null, user: null, projects: [], buildings: [], features: [], grants: [], memberships: [], rows: [], units: [], sourceRows: [], imports: [] });
  clearConsumption(); populate($('project'), [], 'Nessun progetto'); populate($('building'), [], 'Nessun condominio');
  $('password').value = ''; $('account').textContent = ''; $('product-label').textContent = 'Area web'; $('results').replaceChildren(); showAuth(false);
}
async function loadProjects() {
  const generation = ++state.generation;
  setEmpty('Caricamento in corso', 'Stiamo cercando i tuoi progetti.');
  const selected = $('project').value;
  const [projects, features, grants, memberships] = await Promise.all([
    allRows('projects', { select: 'id,name', order: 'name.asc,id.asc' }),
    allRows('project_features', { select: 'project_id,feature,enabled', order: 'project_id.asc,feature.asc' }),
    allRows('project_feature_grants', { select: 'project_id,user_id,feature,permission', user_id: `eq.${state.user.id}`, order: 'project_id.asc,feature.asc,permission.asc' }),
    allRows('project_members', { select: 'project_id,user_id,role', user_id: `eq.${state.user.id}`, order: 'project_id.asc' }),
  ]);
  if (generation !== state.generation) return;
  Object.assign(state, { projects, features, grants, memberships }); populate($('project'), projects, 'Nessun progetto');
  $('project-switch').hidden = projects.length <= 1; // one project needs no choice: its name is the heading
  if (projects.some(p => p.id === selected)) $('project').value = selected;
  if (!projects.length) { setMode('objects'); $('sections').hidden = true; populate($('building'), [], 'Nessun condominio'); setEmpty('Nessun progetto', 'Crea un progetto nell’app Object Finder per iniziare.'); return; }
  await loadBuildings();
}
async function loadBuildings() {
  const generation = ++state.generation; const projectId = $('project').value;
  $('open-permissions').hidden = !state.memberships.some(m => m.project_id === projectId && ['owner', 'admin'].includes(m.role));
  // Buildings exist for water consumption only: the inventory never needs them.
  $('open-buildings').hidden = !(state.features.some(f => f.project_id === projectId && f.feature === 'water' && f.enabled)
    && state.memberships.some(m => m.project_id === projectId && ['owner', 'admin', 'editor'].includes(m.role)));
  syncSettings();
  const water = canViewWater(state.features, state.grants, projectId, state.user.id);
  const inventoryView = state.features.some(f => f.project_id === projectId && f.feature === 'inventory_analytics' && f.enabled)
    && state.grants.some(g => g.project_id === projectId && g.user_id === state.user.id && g.feature === 'inventory_analytics' && g.permission === 'view');
  // Objects are always there; water and inventory analysis appear when enabled and granted.
  // The page reopens on the section last used in this project, else on water consumption.
  const available = { objects: true, water, inventory: inventoryView };
  $('tab-water').hidden = !water; $('tab-inventory').hidden = !inventoryView; $('sections').hidden = !water && !inventoryView;
  let remembered = sections.get(projectId) ?? null;
  try { remembered ??= globalThis.localStorage?.getItem(`objectfinder.section.${projectId}`) ?? null; } catch { /* storage unavailable */ }
  const mode = available[remembered] ? remembered : water ? 'water' : 'objects';
  setMode(mode);
  clearConsumption();
  $('open-review').hidden = true;
  state.buildings = [];
  populate($('building'), [], 'Caricamento…');
  if (mode === 'inventory') { $('results').replaceChildren(); $('count').textContent = ''; await inventoryHome.open(); return; }
  if (mode === 'objects') { $('results').replaceChildren(); $('count').textContent = ''; await objectsHome.open(); return; }
  setEmpty('Caricamento in corso', 'Stiamo cercando i condomini del progetto.');
  const { rows: buildings } = await buildingRows(allRows, { project_id: `eq.${projectId}`, order: 'name.asc,id.asc' }, 'id,name');
  if (generation !== state.generation) return;
  state.buildings = buildings; populate($('building'), buildings, 'Nessun condominio');
  // One condominium needs no choice: its name heads the drawing and the summary instead.
  $('building-field').hidden = buildings.length <= 1;
  if (!buildings.length) { setEmpty('Nessun condominio', 'Aggiungi un condominio al progetto (Impostazioni progetto › Condomini) per consultare i consumi.'); return; }
  await loadConsumption();
}
// One name per section, the same in the tab, the top bar, back links and the browser tab. The
// heading names the project: the tab already says which section is open.
const HEADINGS = {
  water: [WATER, 'Consumi d’acqua registrati, per periodo e appartamento.'],
  inventory: ['Analisi inventario', 'Oggetti del progetto, o di un luogo e dei luoghi al suo interno.'],
  objects: ['Oggetti', 'Dove si trovano le cose del progetto, in elenco o sulla mappa.'],
};
let currentMode = 'objects';
function setMode(mode) {
  const [section, subtitle] = HEADINGS[mode]; currentMode = mode;
  const projectName = state.projects.find(p => p.id === $('project').value)?.name;
  $('product-label').textContent = section; $('dashboard-title').textContent = projectName || section; $('dashboard-subtitle').textContent = subtitle;
  document.title = `${section} · Object Finder`;
  $('water-filters').hidden = mode !== 'water'; $('water-view').hidden = mode !== 'water';
  $('inventory-home').hidden = mode !== 'inventory'; $('inventory-filters').hidden = mode !== 'inventory';
  $('objects-home').hidden = mode !== 'objects'; $('objects-filters').hidden = mode !== 'objects';
  for (const tab of ['objects', 'water', 'inventory']) $(`tab-${tab}`).setAttribute('aria-current', String(tab === mode));
  if (mode !== 'inventory') inventoryHome.invalidate();
  if (mode !== 'objects') objectsHome.invalidate();
}
async function loadConsumption() {
  const generation = ++state.generation; const projectId = $('project').value; const buildingId = $('building').value;
  if (!buildingId) return;
  clearConsumption(); setEmpty('Caricamento in corso', 'Stiamo leggendo i consumi registrati.');
  const filters = { project_id: `eq.${projectId}`, building_id: `eq.${buildingId}` };
  const [units, rows] = await Promise.all([
    allRows('water_units', { ...filters, select: 'id,label,section', order: 'id.asc' }),
    allRows('water_consumption', { ...filters, select: 'id,unit_id,kind,period_start,period_end,amount,import_row_id,updated_at', order: 'period_start.desc,id.asc' }),
  ]);
  if (generation !== state.generation) return;
  const canReadSource = state.grants.some(g => g.project_id === projectId && g.user_id === state.user.id && g.feature === 'water' && g.permission === 'import');
  let sourceRows = [], imports = [];
  if (canReadSource && rows.some(row => row.import_row_id)) {
    try {
      [sourceRows, imports] = await Promise.all([
        allRows('water_import_rows', { ...filters, select: 'id,import_id,source_row', order: 'id.asc' }),
        allRows('water_imports', { ...filters, select: 'id,source_name,source_type,confirmed_at', order: 'id.asc' }),
      ]);
    } catch { sourceRows = []; imports = []; }
  }
  if (generation !== state.generation || !state.token) return;
  Object.assign(state, { units, rows, sourceRows, imports });
  const canImport = canReview(state.grants, projectId, state.user.id, 'import');
  // Residents (consultation only) see their own apartment first; importers keep the building view.
  state.resident = !canImport;
  $('open-review').hidden = !canImport; $('open-review').textContent = 'Importa e rivedi';
  // The importer's main action sits in the heading and says how many drafts are waiting for
  // this person: only who created a draft can review it, so other people's drafts are counted apart.
  if (canImport) allRows('water_imports', { ...filters, confirmed_at: 'is.null', select: 'id,created_by' }).then(pending => {
    if (generation !== state.generation || !pending.length) return;
    $('open-review').textContent = `Importa e rivedi · ${draftCount(pending, state.user.id)}`;
    state.draftText = `Da rivedere: ${draftCount(pending, state.user.id)}.`;
    const drafts = state.summaryDrafts; if (drafts) { drafts.textContent = state.draftText; drafts.hidden = false; }
  }).catch(() => {});
  populateFilters(); setFiltersReady(rows.length > 0); renderSite(); refreshWater();
}
// The page follows one selection: the whole complex, a building of the model, or an apartment.
// Summary, model and table all show the same scope.
const unitName = unit => [unit.section, unit.label].filter(Boolean).join(' · ');
function selection() {
  const unit = $('unit').value !== 'all' ? state.units.find(u => u.id === $('unit').value) : null;
  const block = state.block;
  const units = unit ? [unit] : block ? unitsOfBlock(block, state.units) : state.units;
  const label = unit ? (block ? `${block.label} · ${unit.label}` : unitName(unit)) : block ? block.label : '';
  return { unit, block, units, ids: new Set(units.map(u => u.id)), label };
}
function refreshWater() { renderSummary(); renderSitePicker(); renderSelection(); renderRows(); }
function chooseUnit(id) {
  // An apartment chosen anywhere lights up its scala in the drawing.
  const unit = id !== 'all' ? state.units.find(u => u.id === id) : null;
  if (unit && state.siteModel) {
    const block = state.siteModel.blocks.find(b => unitsOfBlock(b, [unit]).length) ?? null;
    state.block = block; state.blockUnits = block ? new Set(unitsOfBlock(block, state.units).map(u => u.id)) : null; state.siteView?.select(block?.id ?? null);
  }
  $('unit').value = id;
  try { globalThis.localStorage?.setItem(`objectfinder.unit.${$('building').value}`, id); } catch { /* storage unavailable */ }
  syncMoreFilters(); refreshWater();
}
function clearSelection() { state.block = null; state.blockUnits = null; state.siteView?.select(null); chooseUnit('all'); }
// What an administrator or a resident wants first: the latest period of the chosen scope, its totals
// compared with the same period a year before, and what is missing.
function rememberedUnit() {
  try { return globalThis.localStorage?.getItem(`objectfinder.unit.${$('building').value}`) ?? null; } catch { return null; }
}
// A resident who has not chosen yet is asked once which apartment is theirs.
function renderChooser(box, el) {
  const units = state.units.slice().sort((a, b) => unitName(a).localeCompare(unitName(b), 'it', { numeric: true }));
  const title = el('h2', 'Il tuo appartamento'); title.id = 'season-title';
  const label = el('label', 'Qual è il tuo appartamento?', 'unit-choice'); const select = document.createElement('select');
  for (const unit of units) select.add(new Option(unitName(unit), unit.id));
  label.append(select);
  const show = el('button', 'Mostra i miei consumi', 'button primary'); show.type = 'button'; show.addEventListener('click', () => chooseUnit(select.value));
  const all = el('button', 'Vedi tutto il condominio', 'button text'); all.type = 'button'; all.addEventListener('click', () => chooseUnit('all'));
  const actions = el('div', null, 'unit-choice-actions'); actions.append(show, all);
  box.append(title, el('p', 'La pagina si aprirà sempre su di lui; potrai cambiarlo quando vuoi.', 'season-note'), label, actions);
}
function renderSummary() {
  const el = (tag, text, className) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (className) n.className = className; return n; };
  const box = $('season-summary'); const scope = selection();
  if (state.resident && state.units.length && state.rows.length && rememberedUnit() == null) {
    box.replaceChildren(); box.hidden = false; state.summaryDrafts = null; renderChooser(box, el); return;
  }
  const summary = seasonSummary(state.rows.filter(row => scope.ids.has(row.unit_id)), scope.units);
  box.replaceChildren(); box.hidden = !state.rows.length; state.summaryDrafts = null; if (!state.rows.length) return;
  const mine = state.resident && scope.unit;
  const title = el('h2', mine ? 'Il mio appartamento · ultimo periodo registrato' : 'Ultimo periodo registrato'); title.id = 'season-title';
  const condominium = state.buildings.find(b => b.id === $('building').value)?.name;
  box.append(title, el('p', `${scope.label || (condominium ? `Condominio ${condominium}` : 'Tutto il condominio')}${summary ? ` · ${formatDate(summary.start)} – ${formatDate(summary.end)}` : ''}`, 'season-scope'));
  if (!summary) { box.append(el('p', 'Nessun consumo registrato per questa selezione.', 'season-missing')); }
  else {
    const facts = el('dl', null, 'season-facts');
    const fact = (label, value, note) => { const item = el('div'); item.append(el('dt', label), el('dd', value)); if (note) item.append(el('dd', note, 'season-change')); facts.append(item); };
    const compare = kind => {
      const prev = summary.previous; if (!prev?.[kind === 'cold' ? 'hasCold' : 'hasHot']) return null;
      const text = changeText(summary[kind], prev[kind]); if (!text) return null;
      return `${text === 'come' ? 'Come' : text.charAt(0).toUpperCase() + text.slice(1)} ${text === 'come' ? 'nello' : 'dello'} stesso periodo ${prev.start.slice(0, 4)}–${prev.end.slice(2, 4)}`;
    };
    if (summary.hasCold) fact(KIND_NAMES.cold, `${formatAmount(summary.cold)} m³`, compare('cold'));
    if (summary.hasHot) fact(KIND_NAMES.hot, `${formatAmount(summary.hot)} m³`, compare('hot'));
    box.append(facts);
    // Coverage is about the data, not the water: a plain line under the totals.
    if (!scope.unit) box.append(el('p', `${summary.covered} ${summary.covered === 1 ? 'appartamento' : 'appartamenti'} su ${summary.units} con dati in questo periodo.`, 'season-coverage'));
    if (!scope.unit && summary.missing.length) {
      const shown = summary.missing.slice(0, 6);
      box.append(el('p', `Senza dati in questo periodo: ${shown.join(', ')}${summary.missing.length > shown.length ? ` e altri ${summary.missing.length - shown.length}` : ''}.`, 'season-missing'));
    }
  }
  box.append(el('p', 'Sempre l’ultimo periodo registrato: non cambia con i filtri della tabella.', 'season-note season-foot'));
  if (mine) {
    const change = el('button', 'Cambia appartamento', 'button text change-unit'); change.type = 'button';
    change.addEventListener('click', () => { try { globalThis.localStorage?.removeItem(`objectfinder.unit.${$('building').value}`); } catch { /* storage unavailable */ } state.block = null; state.blockUnits = null; state.siteView?.select(null); $('unit').value = 'all'; syncMoreFilters(); refreshWater(); });
    box.append(change);
  }
  const drafts = el('p', '', 'season-drafts'); drafts.hidden = true; state.summaryDrafts = drafts; box.append(drafts);
  if (state.draftText) { drafts.textContent = state.draftText; drafts.hidden = false; }
}
// The complex model is the main filter: a building, then one of its apartments.
function renderSite() {
  const raw = state.buildings.find(b => b.id === $('building').value)?.site_model;
  let model = null; try { model = raw ? parseSiteModel(raw) : null; } catch { model = null; }
  state.siteModel = model; state.siteView = null;
  $('site-view').hidden = !model; $('water-overview').classList?.toggle('with-model', Boolean(model));
  // With a drawing, the scala and apartment are chosen there; the list stays under "Altri filtri".
  $('water-filters').classList?.toggle('has-model', Boolean(model)); if (!model) return;
  const latest = state.rows.reduce((max, row) => (row.period_end > max ? row.period_end : max), '');
  const describe = id => {
    if (id === 'garage') return 'piano interrato';
    const block = model.blocks.find(b => b.id === id); const units = unitsOfBlock(block, state.units);
    if (!block.section) return `${block.floors} piani`;
    if (!units.length) return `${block.floors} piani · nessun appartamento della scala «${block.section}»`;
    const ids = new Set(units.map(u => u.id));
    const total = state.rows.filter(r => ids.has(r.unit_id) && r.period_end === latest).reduce((sum, r) => sum + Math.round(Number(r.amount) * 1000), 0) / 1000;
    return `${units.length} ${units.length === 1 ? 'appartamento' : 'appartamenti'}${latest ? ` · ${formatAmount(total)} m³ nell’ultimo periodo` : ''}`;
  };
  // An apartment chosen in the filters lights up its building.
  const chosen = $('unit').value !== 'all' ? state.units.find(u => u.id === $('unit').value) : null;
  state.block = chosen ? model.blocks.find(b => unitsOfBlock(b, [chosen]).length) ?? null : null;
  state.siteView = mountSiteView($('site-view'), model, { describe, selected: state.block?.id ?? null, onSelect: block => {
    state.block = block; state.blockUnits = block ? new Set(unitsOfBlock(block, state.units).map(u => u.id)) : null;
    const unit = state.units.find(u => u.id === $('unit').value);
    if (unit && (!block || !unitsOfBlock(block, [unit]).length)) chooseUnit('all'); else refreshWater();
  } });
  state.blockUnits = state.block ? new Set(unitsOfBlock(state.block, state.units).map(u => u.id)) : null;
  const picker = document.createElement('div'); picker.className = 'site-units'; picker.id = 'site-units'; $('site-view').append(picker);
  // Phones: the drawing folds behind "Scegli una scala" so the numbers come first.
  const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'button outlined site-toggle'; toggle.textContent = 'Scegli una scala';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () => { const open = toggle.getAttribute('aria-expanded') !== 'true'; toggle.setAttribute('aria-expanded', String(open)); $('site-view').classList?.toggle('open', open); });
  $('site-view').prepend?.(toggle);
}
function renderSitePicker() {
  const picker = state.siteModel && document.getElementById('site-units'); if (!picker) return;
  picker.replaceChildren();
  const units = state.block ? unitsOfBlock(state.block, state.units) : [];
  if (!units.length) return;
  const title = document.createElement('p'); title.className = 'site-units-title'; title.textContent = `Appartamenti di ${state.block.label}`; picker.append(title);
  const list = document.createElement('div'); list.className = 'site-units-list'; list.setAttribute('role', 'group'); list.setAttribute('aria-label', `Appartamenti di ${state.block.label}`);
  for (const unit of units.slice().sort((a, b) => a.label.localeCompare(b.label, 'it', { numeric: true }))) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'unit-chip'; button.textContent = unit.label;
    const on = $('unit').value === unit.id; button.setAttribute('aria-pressed', String(on));
    button.addEventListener('click', () => chooseUnit(on ? 'all' : unit.id));
    list.append(button);
  }
  picker.append(list);
}
// Above the table: what it shows, and one control to go back to the whole complex.
// The table's subtitle names the selection; one control next to the table goes back to everything.
function renderSelection() {
  const box = $('selection'); const scope = selection();
  box.replaceChildren(); box.hidden = !scope.label; populateUnitList(); if (!scope.label) return;
  const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'button text'; clear.textContent = 'Mostra tutto il condominio';
  clear.addEventListener('click', clearSelection);
  box.append(clear);
}
// With a scala chosen, the apartment list offers only its apartments.
function populateUnitList() {
  const current = $('unit').value; const disabled = $('unit').disabled;
  const units = (state.block ? unitsOfBlock(state.block, state.units) : state.units).slice()
    .sort((a, b) => `${a.section} ${a.label}`.localeCompare(`${b.section} ${b.label}`, 'it', { numeric: true }));
  populate($('unit'), [{ id: 'all', name: state.block ? `Tutti (${state.block.label})` : 'Tutti' }, ...units.map(unit => ({ id: unit.id, name: unitName(unit) }))], 'Tutti');
  $('unit').value = units.some(u => u.id === current) ? current : 'all'; $('unit').disabled = disabled;
}
function populateFilters() {
  const units = state.units.slice().sort((a, b) => `${a.section} ${a.label}`.localeCompare(`${b.section} ${b.label}`, 'it', { numeric: true }));
  populate($('unit'), [{ id: 'all', name: 'Tutti' }, ...units.map(unit => ({ id: unit.id, name: [unit.section, unit.label].filter(Boolean).join(' · ') }))], 'Tutti');
  const values = [...new Set(state.rows.map(row => `${row.period_start}/${row.period_end}`))].sort().reverse();
  populate($('period'), [{ id: 'all', name: 'Tutti' }, ...values.map(value => { const [start, end] = value.split('/'); return { id: value, name: `${formatDate(start)} – ${formatDate(end)}` }; })], 'Tutti');
  // A resident usually looks at one apartment: the last one chosen in this building comes back.
  let remembered = null; try { remembered = globalThis.localStorage?.getItem(`objectfinder.unit.${$('building').value}`); } catch { /* storage unavailable */ }
  if (remembered && state.units.some(unit => unit.id === remembered)) $('unit').value = remembered;
  syncMoreFilters();
}
// On phones the water type, apartment and period sit behind "Altri filtri", which counts the active ones.
function syncMoreFilters() {
  // "Altri filtri" now holds only the apartment list (water type and period sit by the table).
  const active = $('unit').value && $('unit').value !== 'all';
  $('more-filters').textContent = active ? 'Altri filtri (1 attivo)' : 'Altri filtri';
}
function resetFilters() { $('kind').value = 'all'; $('period').value = 'all'; clearSelection(); }
function renderRows() {
  const rows = state.rows.filter(row => (!state.blockUnits || state.blockUnits.has(row.unit_id))
    && ($('kind').value === 'all' || row.kind === $('kind').value)
    && ($('unit').value === 'all' || row.unit_id === $('unit').value)
    && ($('period').value === 'all' || `${row.period_start}/${row.period_end}` === $('period').value));
  // The heading says which periods and water types the table holds, so it never contradicts the summary.
  const period = $('period').value; const kind = $('kind').value;
  const scopeLabel = selection().label;
  $('table-scope').textContent = `${scopeLabel ? `${scopeLabel} · ` : ''}${period === 'all' ? (scopeLabel ? 'tutti i periodi' : 'Tutti i periodi') : `Periodo ${period.split('/').map(formatDate).join(' – ')}`}${kind === 'all' ? '' : `, solo ${KIND_NAMES[kind].replace('Acqua', 'acqua')}`}, in metri cubi.`;
  renderChart(rows);
  if (!rows.length) {
    if (state.rows.length) setEmpty('Nessun risultato per questi filtri', 'Cambia la selezione o mostra tutti i consumi.', { label: 'Mostra tutti', run: resetFilters });
    else setEmpty('Nessun consumo registrato', 'I dati confermati per questo condominio compariranno qui.');
    return;
  }
  const unitMap = new Map(state.units.map(unit => [unit.id, unit]));
  const sourceMap = new Map(state.sourceRows.map(row => [row.id, row]));
  const imports = new Map(state.imports.map(item => [item.id, item]));
  const wrap = document.createElement('div'); wrap.className = 'table-wrap';
  wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Tabella dei consumi');
  // Below 750px the rows become cards (style.css), so the amount is never pushed off-screen.
  const table = document.createElement('table'); table.className = 'consumption-table';
  const head = document.createElement('thead'); const heading = document.createElement('tr');
  // Apartment, period and amount sort the table; the active column says its direction.
  // Origin is for whoever imports: residents would only read "Documento non visibile".
  const showSource = !state.resident;
  for (const [label, key] of [['Appartamento', 'unit'], ['Acqua'], ['Periodo', 'period'], ['Consumo (m³)', 'amount'], ...(showSource ? [['Origine']] : [])]) {
    const th = document.createElement('th'); th.scope = 'col';
    if (!key) th.textContent = label;
    else {
      const active = state.sort.key === key; if (active) th.setAttribute('aria-sort', state.sort.dir === 'asc' ? 'ascending' : 'descending');
      const button = document.createElement('button'); button.type = 'button'; button.className = `sort-button${active ? ` active ${state.sort.dir}` : ''}`; button.textContent = label;
      button.addEventListener('click', () => { state.sort = { key, dir: active && state.sort.dir === 'desc' ? 'asc' : active ? 'desc' : key === 'unit' ? 'asc' : 'desc' }; renderRows(); });
      th.append(button);
    }
    heading.append(th);
  }
  head.append(heading); table.append(head);
  const body = document.createElement('tbody');
  for (const row of sortRows(rows, state.units, state.sort)) {
    const tr = document.createElement('tr'); const unit = unitMap.get(row.unit_id);
    const unitLabel = unit ? [unit.section, unit.label].filter(Boolean).join(' · ') : 'Unità non disponibile';
    const period = `${formatDate(row.period_start)} – ${formatDate(row.period_end)}`;
    const cells = [[unitLabel, 'c-unit'], [KIND_LABELS[row.kind] ?? 'Non specificata', 'c-kind'], [period, 'c-period nowrap'], [formatAmount(row.amount, { minimumFractionDigits: 1 }), 'c-amount']];
    for (const [text, className] of cells) { const td = document.createElement('td'); td.textContent = text; td.className = className; tr.append(td); }
    const source = document.createElement('td'); source.className = 'source-cell c-source';
    const sourceRow = sourceMap.get(row.import_row_id); const sourceImport = sourceRow && imports.get(sourceRow.import_id);
    const title = document.createElement('span');
    title.textContent = !row.import_row_id ? 'Inserito senza documento' : sourceImport ? sourceImport.source_name : 'Documento non visibile';
    source.append(title);
    if (sourceImport && sourceRow) { const detail = document.createElement('small'); detail.textContent = sourceRef(sourceRow.source_row); source.append(detail); }
    // The update date matters only when it differs from the day the import was confirmed.
    const updatedDay = row.updated_at?.slice(0, 10);
    if (updatedDay && updatedDay !== sourceImport?.confirmed_at?.slice(0, 10)) { const updated = document.createElement('small'); updated.textContent = `Aggiornato il ${formatDate(updatedDay)}`; source.append(updated); }
    if (showSource) tr.append(source);
    body.append(tr);
  }
  table.append(body); wrap.append(table); $('results').replaceChildren(wrap);
  // The hint appears only when the table really overflows (not on wide screens, not as cards).
  $('scroll-hint').hidden = !(wrap.scrollWidth > wrap.clientWidth);
  $('count').textContent = `${rows.length} ${rows.length === 1 ? 'voce' : 'voci'}`;
}
function renderChart(rows) {
  const chart = $('water-chart'); chart.replaceChildren(); chart.hidden = true;
  if (!rows.length) return;
  if ($('unit').value === 'all') return; // the trend is per apartment; the summary covers the building
  const data = rows.slice().sort((a, b) => a.period_start.localeCompare(b.period_start)).slice(-50);
  const max = Math.max(...data.map(r => Number(r.amount) || 0));
  const title = document.createElement('h3'); title.textContent = 'Andamento per periodo'; chart.append(title);
  if (rows.length > 50) { const note = document.createElement('p'); note.textContent = 'Sono mostrati i 50 periodi più recenti.'; chart.append(note); }
  const list = document.createElement('ol'); list.className = 'chart-list';
  for (const row of data) {
    const item = document.createElement('li'); const label = document.createElement('span');
    label.textContent = `${formatDate(row.period_start)} – ${formatDate(row.period_end)} · ${KIND_LABELS[row.kind] ?? ''}`;
    const bar = document.createElement('span'); bar.className = 'chart-bar'; bar.style.width = `${max > 0 ? Math.max(0, Number(row.amount) / max * 100) : 0}%`;
    const value = document.createElement('strong'); value.textContent = `${formatAmount(row.amount)} m³`;
    item.append(label, bar, value); list.append(item);
  }
  chart.append(list); chart.hidden = false;
}
async function run(action) { notify(); try { await action(); } catch (error) {
  if (state.token) setEmpty('Impossibile caricare i dati', userMessage(error, 'Controlla la connessione e riprova.'), { label: 'Riprova', run: () => run(action) });
  else notify(userMessage(error, 'Operazione non riuscita. Riprova.'));
} }
$('login-form').addEventListener('submit', event => {
  event.preventDefault(); notify(); $('login-error').hidden = true;
  (async () => {
    if (!validConfig()) throw new Error('La connessione non è configurata. Contatta chi gestisce l’app.');
    const button = $('login-button'); button.disabled = true; button.textContent = 'Accesso in corso…';
    $('login-status').hidden = false; $('login-status').textContent = 'Accesso in corso.';
    try {
      const session = await request('/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: $('email').value.trim(), password: $('password').value }) });
      if (!session.access_token || !session.user?.id) throw new Error('Accesso non riuscito. Riprova.');
      state.token = session.access_token; state.user = session.user; $('password').value = ''; showAuth(true);
      // Pending invites for this (confirmed) email become memberships, as in the Android app.
      try { await request('/rest/v1/rpc/accept_my_invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch { /* retried at next sign-in */ }
      await run(loadProjects);
    } finally { button.disabled = false; button.textContent = 'Accedi'; $('login-status').hidden = true; $('login-status').textContent = ''; }
  })().catch(error => { $('login-error').textContent = userMessage(error, 'Accesso non riuscito. Riprova.'); $('login-error').hidden = false; });
});
$('logout').addEventListener('click', async () => {
  if (permissions.isBusy() || buildingManager.isBusy()) { notify('Attendi il termine dell’operazione prima di uscire.'); return; }
  if (review.isBusy()) { notify('Attendi il termine dell’operazione prima di uscire.'); return; }
  if (review.hasUnsaved() && !globalThis.confirm('Ci sono modifiche non salvate. Vuoi uscire?')) return;
  const token = state.token; signOut(); notify();
  if (!token) return;
  try {
    const response = await fetch(config.supabaseUrl.replace(/\/$/, '') + '/auth/v1/logout?scope=local', {
      method: 'POST', redirect: 'error', headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error();
  } catch { notify('Sei uscito da questa pagina. Non è stato possibile terminare la sessione sul server.'); }
});
$('project').addEventListener('change', () => run(loadBuildings));
$('building').addEventListener('change', () => run(loadConsumption));
$('kind').addEventListener('change', () => { syncMoreFilters(); renderRows(); });
$('unit').addEventListener('change', () => {
  // Choosing an apartment in the filters selects its building in the model too.
  const unit = state.units.find(u => u.id === $('unit').value);
  const block = unit && state.siteModel ? state.siteModel.blocks.find(b => unitsOfBlock(b, [unit]).length) ?? null : null;
  if (state.siteModel) {
    state.block = block; state.blockUnits = block ? new Set(unitsOfBlock(block, state.units).map(u => u.id)) : null;
    state.siteView?.select(block?.id ?? null);
  }
  chooseUnit($('unit').value);
});
$('more-filters').addEventListener('click', () => {
  const open = $('more-filters').getAttribute('aria-expanded') !== 'true';
  $('more-filters').setAttribute('aria-expanded', String(open)); $('water-filters').classList?.toggle('expanded', open);
});
$('period').addEventListener('change', () => { syncMoreFilters(); renderRows(); });
// Project settings: one secondary entry for buildings and members, closed after a choice or a click elsewhere.
function syncSettings() { $('project-settings').hidden = $('open-buildings').hidden && $('open-permissions').hidden; }
const closeSettings = () => $('project-settings').removeAttribute?.('open');
globalThis.document.addEventListener?.('click', event => { if (!$('project-settings').contains?.(event.target)) closeSettings(); });
$('project-settings').addEventListener?.('keydown', event => { if (event.key === 'Escape') { closeSettings(); $('project-settings').querySelector?.('summary')?.focus(); } });
$('open-review').addEventListener('click', () => { $('dashboard-main').hidden = true; $('review-panel').hidden = false; $('product-label').textContent = 'Importazioni'; review.open(); });
$('open-permissions').addEventListener('click', () => { closeSettings(); $('dashboard-main').hidden = true; $('permissions-panel').hidden = false; permissions.open(); $('product-label').textContent = 'Membri e permessi'; });
for (const tab of ['objects', 'water', 'inventory']) $(`tab-${tab}`).addEventListener('click', () => {
  sections.set($('project').value, tab);
  try { globalThis.localStorage?.setItem(`objectfinder.section.${$('project').value}`, tab); } catch { /* storage unavailable */ }
  run(loadBuildings);
});
$('open-buildings').addEventListener('click', () => { closeSettings(); $('dashboard-main').hidden = true; $('buildings-panel').hidden = false; $('product-label').textContent = 'Condomini'; buildingManager.open(); });
globalThis.addEventListener?.('beforeunload', event => { if (review.hasUnsaved() || review.isBusy()) event.preventDefault(); });
if (!validConfig()) notify('La connessione non è configurata. Contatta chi gestisce l’app.');
