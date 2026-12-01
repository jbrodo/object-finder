import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createPermissions } from './permissions.js';
import { emailOutcome, inviteExpired, inviteMessage, memberError } from './members.js';

class Node {
  constructor(tag = '') { this.tag = tag; this.children = []; this.events = {}; this.attributes = {}; this.checked = false; this.textContent = ''; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  addEventListener(name, fn) { this.events[name] = fn; }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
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
    const check = walk(root).find(n => n.attributes['aria-label'] === 'Consulta: a@example.com · Consumi d’acqua');
    check.checked = true; await check.events.change();
    assert.equal(JSON.parse(calls[0].options.body).permission, 'view');
    reject = true; check.checked = false; await check.events.change();
    assert.equal(check.checked, true);
    assert.ok(walk(root).some(n => n.textContent === 'Impossibile aggiornare il permesso. Riprova.'));
  } finally { delete globalThis.document; }
});

const text = root => walk(root).map(n => n.textContent).join(' ');
const byLabel = (root, label) => walk(root).find(n => n.attributes['aria-label'] === label);
const byText = (root, value) => walk(root).find(n => n.tag === 'button' && n.textContent === value);

function membersPanel({ invites = [], fail = {}, sendInvite } = {}) {
  const root = new Node('section'); const calls = [];
  let members = [{ user_id: 'me', email: 'io@example.com', role: 'owner' }, { user_id: 'u2', email: 'b@example.com', role: 'viewer' }];
  const ui = createPermissions({ root, close() {}, context: () => ({ projectId: 'p', projectName: 'Condominio', userId: 'me' }),
    allRows: async (table, filters) => { calls.push({ table, filters }); return table === 'project_invites' ? invites : []; },
    request: async (path, options = {}) => {
      if (path.includes('list_project_members')) return members;
      const body = options.body ? JSON.parse(options.body) : null; calls.push({ path, body, method: options.method });
      const name = path.split('?')[0].split('/').pop();
      if (fail[name]) throw fail[name];
      if (name === 'add_project_member') { members = members.map(m => m.email === body.p_email ? { ...m, role: body.p_role } : m); return body.p_project; }
      if (name === 'remove_project_member') { members = members.filter(m => m.user_id !== body.p_user); return null; }
      if (name === 'invite_project_member') return body.p_email === 'esiste@example.com' ? 'added' : 'invited';
      if (name === 'send-invite') { if (sendInvite) throw sendInvite; return { sent: true }; }
      if (name === 'project_invites') return [{ id: 'i1' }];
      return [{}];
    } });
  return { root, calls, ui };
}

test('members: change role, remove with confirmation, owner and self stay read-only', async () => {
  globalThis.document = { createElement: tag => new Node(tag), createTextNode: t => { const n = new Node(); n.textContent = t; return n; } };
  try {
    const { root, calls, ui } = membersPanel(); await ui.open();
    assert.equal(byLabel(root, 'Ruolo di io@example.com'), undefined);
    const role = byLabel(root, 'Ruolo di b@example.com'); role.value = 'editor'; await role.events.change();
    assert.deepEqual(calls.find(c => c.path?.endsWith('add_project_member')).body, { p_project: 'p', p_email: 'b@example.com', p_role: 'editor' });
    assert.ok(text(root).includes('Ruolo aggiornato.'));
    assert.equal(byLabel(root, 'Ruolo di b@example.com').value, 'editor');
    globalThis.confirm = () => false; byLabel(root, 'Rimuovi b@example.com').events.click();
    assert.ok(!calls.some(c => c.path?.endsWith('remove_project_member')));
    globalThis.confirm = () => true; await byLabel(root, 'Rimuovi b@example.com').events.click();
    await new Promise(r => setTimeout(r));
    assert.deepEqual(calls.find(c => c.path?.endsWith('remove_project_member')).body, { p_project: 'p', p_user: 'u2' });
    assert.ok(text(root).includes('Membro rimosso.'));
    assert.equal(byLabel(root, 'Ruolo di b@example.com'), undefined);
  } finally { delete globalThis.document; delete globalThis.confirm; }
});

test('members: a rejected role change is reverted with an explanation', async () => {
  globalThis.document = { createElement: tag => new Node(tag), createTextNode: t => { const n = new Node(); n.textContent = t; return n; } };
  try {
    const { root, ui } = membersPanel({ fail: { add_project_member: Object.assign(new Error('x'), { status: 403, code: '42501' }) } }); await ui.open();
    const role = byLabel(root, 'Ruolo di b@example.com'); role.value = 'admin'; await role.events.change();
    assert.equal(role.value, 'viewer');
    assert.ok(text(root).includes('Solo il proprietario e gli amministratori'));
  } finally { delete globalThis.document; }
});

test('members: adding an account, inviting a new email and falling back to a manual message', async () => {
  globalThis.document = { createElement: tag => new Node(tag), createTextNode: t => { const n = new Node(); n.textContent = t; return n; } };
  try {
    const { root, calls, ui } = membersPanel({ sendInvite: new TypeError('Failed to fetch') }); await ui.open();
    const form = () => walk(root).find(n => n.tag === 'form');
    const email = () => walk(form()).find(n => n.tag === 'input');
    email().value = 'non-valida'; form().events.submit({});
    assert.ok(text(root).includes('Scrivi un indirizzo email valido.'));
    email().value = 'B@example.com'; form().events.submit({});
    assert.ok(text(root).includes('è già membro'));
    assert.ok(!calls.some(c => c.path?.endsWith('invite_project_member')));
    email().value = ' Esiste@Example.com '; await form().events.submit({});
    assert.ok(text(root).includes('esiste@example.com aggiunto come collaboratore.'));
    assert.ok(!calls.some(c => c.path?.includes('send-invite')));
    email().value = 'nuovo@example.com'; await form().events.submit({});
    assert.deepEqual(calls.find(c => c.body?.p_email === 'nuovo@example.com').body, { p_project: 'p', p_email: 'nuovo@example.com', p_role: 'editor' });
    assert.deepEqual(calls.find(c => c.path?.includes('send-invite')).body, { project_id: 'p', email: 'nuovo@example.com' });
    assert.ok(text(root).includes('Mandagli tu questo messaggio'));
    assert.ok(text(root).includes('«Condominio»'));
    assert.ok(byText(root, 'Copia messaggio'));
  } finally { delete globalThis.document; }
});

test('members: pending invites can be renewed or revoked', async () => {
  globalThis.document = { createElement: tag => new Node(tag), createTextNode: t => { const n = new Node(); n.textContent = t; return n; } };
  try {
    const invites = [{ id: 'i1', email: 'old@example.com', role: 'viewer', expires_at: '2000-01-01T00:00:00Z' }];
    const { root, calls, ui } = membersPanel({ invites }); await ui.open();
    assert.ok(text(root).includes('scaduto'));
    assert.deepEqual(calls.find(c => c.table === 'project_invites').filters.accepted_at, 'is.null');
    await byLabel(root, 'Reinvia l’invito a old@example.com').events.click();
    assert.deepEqual(calls.find(c => c.path?.endsWith('invite_project_member')).body, { p_project: 'p', p_email: 'old@example.com', p_role: 'viewer' });
    assert.ok(text(root).includes('Invito inviato.'));
    globalThis.confirm = () => true; await byLabel(root, 'Revoca l’invito a old@example.com').events.click();
    await new Promise(r => setTimeout(r));
    const revoke = calls.find(c => c.method === 'DELETE');
    assert.match(revoke.path, /project_invites\?id=eq.i1&project_id=eq.p/);
    assert.ok(text(root).includes('Invito revocato.'));
  } finally { delete globalThis.document; delete globalThis.confirm; }
});

test('member helpers', () => {
  assert.match(inviteMessage('Casa', 'a@b.it', 'viewer'), /«Casa».*solo lettura/);
  assert.equal(inviteExpired({ expires_at: '2000-01-01T00:00:00Z' }), true);
  assert.equal(inviteExpired({ expires_at: '2999-01-01T00:00:00Z' }), false);
  assert.match(memberError({ code: '22023' }), /email non valido/);
  assert.equal(emailOutcome(null).sent, true);
  assert.equal(emailOutcome({ status: 429, detail: { message: 'Riprova tra 5 minuti.' } }).text, 'Riprova tra 5 minuti.');
  assert.equal(emailOutcome({ status: 404 }).sent, false);
});

test('members without access are flagged and new accounts can get «Consulta» right away', async () => {
  globalThis.document = { createElement: tag => new Node(tag), createTextNode: t => { const n = new Node(); n.textContent = t; return n; } };
  try {
    const root = new Node('section'); const calls = [];
    const members = [{ user_id: 'me', email: 'io@example.com', role: 'owner' }, { user_id: 'u2', email: 'b@example.com', role: 'viewer' }];
    const ui = createPermissions({ root, close() {}, context: () => ({ projectId: 'p', projectName: 'Casa', userId: 'me' }),
      allRows: async table => table === 'project_features' ? [{ feature: 'water', enabled: true }, { feature: 'inventory_analytics', enabled: false }]
        : table === 'project_feature_grants' ? [{ feature: 'water', user_id: 'me', permission: 'view' }] : [],
      request: async (path, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : null; calls.push({ path, body });
        if (path.includes('list_project_members')) return members;
        if (path.includes('invite_project_member')) { members.push({ user_id: 'u3', email: body.p_email, role: body.p_role }); return 'added'; }
        return [{}];
      } });
    await ui.open();
    const warnings = walk(root).filter(n => n.className === 'member-warning');
    assert.equal(warnings.length, 1);
    assert.equal(byLabel(root, 'Importa: b@example.com · Analisi inventario'), undefined);
    assert.ok(byLabel(root, 'Gestisce: b@example.com · Consumi d’acqua'));
    assert.ok(text(root).includes('elimina appartamenti e consumi registrati'), 'each permission explains itself under its name');
    assert.ok(byText(root, 'Dai «Consulta» a tutti (1 membro)'), 'one step gives «Consulta» to whoever lacks it');
    await byText(root, 'Dai «Consulta» a tutti (1 membro)').events.click();
    assert.deepEqual(calls.findLast(c => c.path === '/rest/v1/project_feature_grants').body, [{ project_id: 'p', feature: 'water', user_id: 'u2', permission: 'view' }]);
    calls.length = 0;
    const form = walk(root).find(n => n.tag === 'form');
    walk(form).find(n => n.tag === 'input' && n.type === 'email').value = 'nuova@example.com';
    await form.events.submit({});
    const grant = calls.find(c => c.path === '/rest/v1/project_feature_grants');
    assert.deepEqual(grant.body, [{ project_id: 'p', feature: 'water', user_id: 'u3', permission: 'view' }]);
    assert.ok(text(root).includes('nuova@example.com aggiunto come collaboratore, con «Consulta» sulle funzioni attive.'));
  } finally { delete globalThis.document; }
});
