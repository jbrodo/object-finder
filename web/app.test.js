import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

class Element {
  constructor() { this.hidden = false; this.disabled = false; this.value = ''; this.textContent = ''; this.children = []; this.events = {}; this.style = {}; }
  addEventListener(name, fn) { this.events[name] = fn; }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  add(option) { this.children.push(option); if (this.children.length === 1) this.value = option.value; }
  setAttribute(name, value) { this[name] = value; }
}
const findText = element => [element.textContent, ...(element.children ?? []).flatMap(child => findText(child))];
const settle = () => new Promise(resolve => setTimeout(resolve, 15));

test('sign in, load authorized consumption, sign out and deny unauthorized project', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'objectfinder-web-test-'));
  try {
    for (const file of ['app.js', 'domain.js', 'review.js', 'review-domain.js', 'permissions.js', 'members.js', 'inventory-analytics.js', 'buildings.js', 'map.js', 'objects.js', 'site-model.js', 'xlsx.js', 'xlsx-import.js', 'package.json']) await writeFile(join(dir, file), await readFile(new URL(file, import.meta.url)));
    await writeFile(join(dir, 'config.js'), "export const supabaseUrl='https://test.supabase.co'; export const supabaseAnonKey='public-key';");
    const ids = ['login-panel', 'dashboard', 'dashboard-main', 'review-panel', 'open-review', 'permissions-panel', 'open-permissions', 'buildings-panel', 'open-buildings', 'water-chart', 'logout', 'account', 'notice', 'results', 'count', 'project', 'building', 'kind', 'unit', 'period', 'scroll-hint', 'password', 'email', 'login-form', 'login-button', 'login-status', 'login-error', 'dashboard-title', 'dashboard-subtitle', 'water-filters', 'water-view', 'inventory-home', 'inventory-filters', 'product-label', 'sections', 'tab-objects', 'tab-water', 'tab-inventory', 'objects-home', 'objects-filters', 'more-filters', 'project-settings', 'site-view', 'season-summary', 'water-overview', 'selection', 'table-scope'];
    const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
    elements.kind.value = 'all'; elements.email.value = 'test@example.com'; elements.password.value = 'password';
    globalThis.document = { getElementById: id => elements[id], createElement: () => new Element() };
    globalThis.Option = class { constructor(name, value) { this.textContent = name; this.value = value; } };
    let allow = true, failProjects = true, failLogin = true, accepted = 0, inventoryOnly = false;
    globalThis.fetch = async (url, options) => {
      const path = new URL(url).pathname;
      if (path === '/auth/v1/token') {
        if (failLogin) { failLogin = false; return { ok: false, status: 400 }; }
        return { ok: true, json: async () => ({ access_token: 'token', user: { id: 'u', email: 'test@example.com' } }) };
      }
      if (path === '/auth/v1/logout') return { ok: true };
      assert.equal(options.headers.Authorization, 'Bearer token');
      if (path === '/rest/v1/rpc/accept_my_invites') { accepted++; return { ok: true, status: 200, json: async () => 0 }; }
      if (path === '/rest/v1/projects' && failProjects) { failProjects = false; throw new Error('Rete non disponibile'); }
      const data = {
        '/rest/v1/projects': [{ id: 'p', name: 'Casa' }],
        '/rest/v1/project_members': [{ project_id: 'p', user_id: 'u', role: 'owner' }],
        '/rest/v1/project_features': inventoryOnly ? [{ project_id: 'p', feature: 'inventory_analytics', enabled: true }] : [{ project_id: 'p', feature: 'water', enabled: true }],
        '/rest/v1/project_feature_grants': inventoryOnly ? [{ project_id: 'p', user_id: 'u', feature: 'inventory_analytics', permission: 'view' }]
          : allow ? [{ project_id: 'p', user_id: 'u', feature: 'water', permission: 'view' }, { project_id: 'p', user_id: 'u', feature: 'water', permission: 'import' }] : [],
        '/rest/v1/places': [{ id: 'h', parent_id: null, name: 'Casa' }, { id: 'c', parent_id: 'h', name: 'Cantina' }],
        '/rest/v1/objects': [{ id: 'o', place_id: 'c', category: 'Attrezzi', status: 'active' }],
        '/rest/v1/buildings': [{ id: 'b', name: 'Edificio' }],
        '/rest/v1/water_units': [{ id: 'unit', label: 'A1', section: '' }],
        '/rest/v1/water_consumption': [{ id: 'row', unit_id: 'unit', kind: 'cold', period_start: '2024-01-01', period_end: '2024-12-31', amount: '12.5', import_row_id: 'source', updated_at: '2025-01-02T12:00:00Z' }],
        '/rest/v1/water_import_rows': [{ id: 'source', import_id: 'imp', source_row: 'Foglio 1!E2' }],
        '/rest/v1/water_imports': [{ id: 'imp', source_name: 'prospetto.xlsx', source_type: 'xlsx' }],
      }[path];
      assert.ok(data, path);
      return { ok: true, headers: { get: () => `0-${Math.max(0, data.length - 1)}/${data.length}` }, json: async () => data };
    };
    await import(pathToFileURL(join(dir, 'app.js')));
    elements['login-form'].events.submit({ preventDefault() {}, submitter: new Element() });
    assert.equal(elements['login-status'].hidden, false);
    assert.equal(elements['login-button'].textContent, 'Accesso in corso…');
    await settle();
    assert.equal(elements['login-error'].hidden, false);
    assert.match(elements['login-error'].textContent, /Controlla email e password/);
    elements['login-form'].events.submit({ preventDefault() {}, submitter: new Element() });
    await settle();
    assert.equal(elements.dashboard.hidden, false);
    assert.equal(accepted, 1);
    assert.ok(findText(elements.results).includes('Impossibile caricare i dati'));
    elements.results.children[0].children[2].events.click();
    await settle();
    assert.ok(findText(elements.results).includes('12,5'));
    assert.ok(findText(elements.results).includes('A1'));
    assert.ok(findText(elements.results).includes('prospetto.xlsx'));
    assert.equal(elements['open-review'].textContent, 'Importa e rivedi · 1 di altri');
    assert.ok(findText(elements['season-summary']).some(t => t.startsWith('Ultimo periodo')), 'the page opens on the latest period');
    assert.ok(findText(elements['season-summary']).includes('Da rivedere: 1 di altri.'));
    assert.ok(findText(elements.results).includes('Foglio «Foglio 1» · cella E2'));
    elements.unit.value = 'unit'; elements.unit.events.change();
    assert.ok(findText(elements['water-chart']).includes('12,5 m³'));
    elements.kind.value = 'hot'; elements.kind.events.change();
    assert.equal(elements['table-scope'].textContent, 'A1 · tutti i periodi, solo acqua calda (ACS), in metri cubi.', 'the subtitle names the chosen apartment');
    assert.ok(findText(elements.results).includes('Nessun risultato per questi filtri'));
    elements.results.children[0].children[2].events.click();
    assert.ok(findText(elements.results).includes('12,5'));
    await elements.logout.events.click();
    assert.equal(elements.dashboard.hidden, true);
    assert.equal(elements.results.children.length, 0);
    assert.equal(elements['water-chart'].children.length, 0);
    assert.equal(elements['water-chart'].hidden, true);
    allow = false; elements.password.value = 'password';
    elements['login-form'].events.submit({ preventDefault() {}, submitter: new Element() });
    await settle();
    // Without water access the page opens on the objects, always available to members.
    assert.equal(elements['water-filters'].hidden, true);
    assert.equal(elements['dashboard-title'].textContent, 'Casa'); // the heading names the project
    assert.equal(elements['product-label'].textContent, 'Oggetti');
    assert.equal(elements['objects-home'].hidden, false);
    assert.equal(elements.sections.hidden, true);
    assert.ok(findText(elements['objects-home']).includes('Casa › Cantina'));
    assert.ok(findText(elements['objects-filters']).includes('Attrezzi'));
    // Only the inventory analysis is active: its tab appears and opens it, without water filters.
    inventoryOnly = true; await elements.logout.events.click(); elements.password.value = 'password';
    elements['login-form'].events.submit({ preventDefault() {}, submitter: new Element() }); await settle();
    assert.equal(elements['tab-inventory'].hidden, false); assert.equal(elements['tab-water'].hidden, true);
    elements['tab-inventory'].events.click(); await settle();
    assert.equal(elements['dashboard-title'].textContent, 'Casa');
    assert.equal(elements['water-view'].hidden, true);
    assert.equal(elements['inventory-home'].hidden, false);
    assert.ok(findText(elements['inventory-home']).includes('Oggetti nel progetto'));
    assert.ok(findText(elements['inventory-filters']).includes('Casa › Cantina'));
    assert.equal(elements['product-label'].textContent, 'Analisi inventario');
    assert.equal(globalThis.document.title, 'Analisi inventario · Object Finder');
  } finally {
    delete globalThis.document; delete globalThis.Option; delete globalThis.fetch;
    await rm(dir, { recursive: true, force: true });
  }
});
