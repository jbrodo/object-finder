import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createPermissions } from './permissions.js';

class Node {
  constructor(tag = '') { this.tag = tag; this.children = []; this.events = {}; this.attributes = {}; this.checked = false; this.textContent = ''; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  addEventListener(name, fn) { this.events[name] = fn; }
  setAttribute(name, value) { this.attributes[name] = value; }
}
const walk = node => [node, ...node.children.flatMap(walk)];

test('explicit member grants are saved and a rejected change is reversed', async () => {
  globalThis.document = { createElement: tag => new Node(tag), createTextNode: text => { const n = new Node(); n.textContent = text; return n; } };
  try {
    const root = new Node('section'); const calls = []; let reject = false;
    const ui = createPermissions({ root, close() {}, context: () => ({ projectId: 'p' }),
      allRows: async table => table === 'project_features' ? [{ feature: 'water', enabled: true }] : [],
      request: async (path, options) => {
        if (path.includes('list_project_members')) return [{ user_id: 'u', email: 'a@example.com', role: 'viewer' }];
        calls.push({ path, options }); if (reject) throw new Error('denied'); return [{}];
      } });
    await ui.open();
    const check = walk(root).find(n => n.attributes['aria-label'] === 'Consulta: a@example.com · Consumi acqua');
    check.checked = true; await check.events.change();
    assert.equal(JSON.parse(calls[0].options.body).permission, 'view');
    reject = true; check.checked = false; await check.events.change();
    assert.equal(check.checked, true);
    assert.ok(walk(root).some(n => n.textContent === 'Impossibile aggiornare il permesso. Riprova.'));
  } finally { delete globalThis.document; }
});
