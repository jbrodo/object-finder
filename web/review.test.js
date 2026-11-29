import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createReview } from './review.js';

class Node {
  constructor(tag = '') { this.tagName = tag; this.children = []; this.events = {}; this.attributes = {}; this.value = ''; this.textContent = ''; this.checked = false; this.disabled = false; }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  add(child) { this.append(child); if (this.children.length === 1) this.value = child.value; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, handler) { this.events[name] = handler; }
  querySelector(selector) { return walk(this).find(node => selector === '[data-review-status]' && Object.hasOwn(node.attributes, 'data-review-status')) || null; }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
}
function walk(node) { return [node, ...node.children.flatMap(walk)]; }
const byText = (root, text) => walk(root).find(node => node.textContent === text);

test('review keeps confirmation disabled until the corrected row is saved and checked', async () => {
  globalThis.document = { createElement: tag => new Node(tag) };
  globalThis.Option = class extends Node { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } };
  globalThis.confirm = () => true;
  try {
    const root = new Node('section'); const requests = []; let failConfirm = true;
    const row = { id: 'r', source_row: 'Foglio!E2', source_unit_label: 'A1', source_period_label: '2024', source_amount: '12,5', source_warnings: [], unit_id: 'u1', kind: 'cold', period_start: '2024-01-01', period_end: '2024-12-31', amount: 12.5 };
    const review = createReview({ root, close() {}, context: () => ({ projectId: 'p', buildingId: 'b', userId: 'user', grants: [
      { project_id: 'p', user_id: 'user', feature: 'water', permission: 'edit' },
    ] }), allRows: async table => ({
      water_imports: [{ id: 'd', source_name: 'foto.jpg', created_by: 'user', confirmed_at: null }],
      water_units: [{ id: 'u1', label: 'A1', section: '' }], water_import_rows: [row], water_import_documents: [],
    })[table], uploadDocument: async () => ({ id: 'doc', filename: 'foto.png', media_type: 'image/png', storage_path: 'p/d/doc' }),
    downloadDocument: async () => new Blob(['photo']), request: async (path, options) => {
      requests.push({ path, options });
      if (path.includes('/rpc/') && failConfirm) { failConfirm = false; throw new Error('conflict'); }
      return path.includes('/rpc/') ? 1 : [row];
    } });
    await review.open();
    await byText(root, 'foto.jpg').events.click();
    const upload = walk(root).find(node => node.tagName === 'form' && node.className === 'document-upload');
    walk(upload).find(node => node.type === 'file').files = [{ name: 'foto.png', type: 'image/png', size: 4 }];
    await upload.events.submit({ preventDefault() {} });
    assert.ok(byText(root, 'foto.png'));
    const form = walk(root).find(node => node.tagName === 'form' && node.className === 'review-row');
    const confirm = byText(root, 'Conferma importazione');
    const checkbox = walk(form).find(node => node.type === 'checkbox');
    const amount = walk(form).find(node => node.inputMode === 'decimal');
    assert.equal(confirm.disabled, true);
    amount.value = '12,6'; amount.events.input();
    checkbox.checked = true; checkbox.events.change();
    assert.equal(checkbox.checked, false);
    await form.events.submit({ preventDefault() {} });
    checkbox.checked = true; checkbox.events.change();
    assert.equal(confirm.disabled, false);
    await confirm.events.click();
    assert.match(walk(root).find(node => node.attributes['data-review-status'] !== undefined).textContent, /Impossibile confermare/);
    assert.equal(confirm.disabled, false);
    await confirm.events.click();
    assert.equal(requests[0].options.method, 'PATCH');
    const confirmation = JSON.parse(requests[1].options.body);
    assert.equal(confirmation.p_rows[0].amount, '12.6');
    assert.ok(byText(root, 'Importazione confermata'));
  } finally { delete globalThis.document; delete globalThis.Option; delete globalThis.confirm; }
});

test('another member’s draft is displayed without edit or confirmation controls', async () => {
  globalThis.document = { createElement: tag => new Node(tag) };
  globalThis.Option = class extends Node { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } };
  try {
    const root = new Node('section');
    const review = createReview({ root, close() {}, context: () => ({ projectId: 'p', buildingId: 'b', userId: 'viewer', grants: [] }),
      allRows: async table => ({ water_imports: [{ id: 'd', source_name: 'altra.xlsx', created_by: 'owner', confirmed_at: null }],
        water_units: [{ id: 'u1', label: 'A1', section: '' }], water_import_rows: [{ id: 'r', source_row: 'A1' }], water_import_documents: [] })[table],
      request: async () => { throw new Error('unexpected mutation'); } });
    await review.open(); await byText(root, 'altra.xlsx').events.click();
    assert.equal(byText(root, 'Conferma importazione').disabled, true);
    assert.equal(byText(root, 'Salva riga').disabled, true);
    assert.ok(byText(root, 'Solo chi ha creato questa bozza può modificarla o confermarla.'));
  } finally { delete globalThis.document; delete globalThis.Option; }
});

test('an Excel file becomes a draft; a failed attempt is retried with the same id and rows', async () => {
  const { zip } = await import('./zip-fixture.js');
  globalThis.document = { createElement: tag => new Node(tag) };
  globalThis.Option = class extends Node { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } };
  try {
    const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const s = (r, t) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
    const bytes = await zip({
      'xl/workbook.xml': `<workbook ${ns}><sheets><sheet name="AFS" sheetId="1" r:id="rId1"/><sheet name="Note" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': `<worksheet ${ns}><sheetData><row r="1">${s('A1', 'APPARTAMENTO')}${s('B1', 'AFS STAGIONE')}${s('C1', 'ANNO')}</row>`
        + `<row r="2">${s('A2', 'A1')}<c r="B2"><v>12,5</v></c>${s('C2', '23/24')}</row><row r="3">${s('A3', 'A2')}<c r="B3"><v>7</v></c>${s('C3', '23/24')}</row></sheetData></worksheet>`,
      'xl/worksheets/sheet2.xml': `<worksheet ${ns}><sheetData><row r="1">${s('A1', 'Riepilogo')}</row></sheetData></worksheet>`,
    });
    const root = new Node('section'); const rpcs = []; const uploads = []; let lookups = 0;
    const grants = ['view', 'import', 'edit'].map(permission => ({ project_id: 'p', user_id: 'user', feature: 'water', permission }));
    const review = createReview({ root, close() {}, context: () => ({ projectId: 'p', buildingId: 'b', userId: 'user', grants }),
      allRows: async table => ({ water_imports: [], water_units: [], water_import_documents: [],
        water_import_rows: rpcs.length ? rpcs[0].p_rows.map((row, i) => ({ id: `r${i}`, source_row: row.source_row, source_warnings: [] })) : [] })[table],
      uploadDocument: async (file, ctx, importId) => { uploads.push({ file, ctx, importId }); return { id: 'doc' }; },
      request: async (path, options) => {
        if (path.includes('/rpc/stage_water_candidates')) { rpcs.push(JSON.parse(options.body)); throw new Error('network'); }
        if (path.startsWith('/rest/v1/water_imports?')) return lookups++ === 0 ? [] : [{ id: rpcs[0].p_import_id }];
        throw new Error(`unexpected ${path}`);
      } });
    await review.open();
    const form = walk(root).find(node => node.className === 'xlsx-import-form');
    const input = walk(form).find(node => node.type === 'file');
    input.files = [new File([bytes], 'consumi.xlsx', { type: '' })];
    await input.events.change();
    const submit = byText(form, 'Crea bozza');
    assert.ok(byText(form, 'Note: intestazioni non riconosciute'));
    assert.ok(byText(form, '2 righe selezionate'));
    assert.equal(submit.disabled, true, 'skipped sheets must be acknowledged');
    const acknowledge = walk(form).find(node => node.type === 'checkbox' && node.parent.textContent.startsWith('Ho controllato che'));
    acknowledge.checked = true; acknowledge.events.change();
    assert.equal(submit.disabled, false);

    await form.events.submit({ preventDefault() {} });
    assert.match(walk(root).find(node => node.attributes['data-review-status'] !== undefined).textContent, /Impossibile creare la bozza/);
    const sheetBox = walk(form).find(node => node.type === 'checkbox' && node.parent.textContent.startsWith('AFS ·'));
    assert.equal(sheetBox.disabled, true, 'rows are frozen after the first attempt');
    assert.equal(uploads.length, 0);

    await form.events.submit({ preventDefault() {} });
    assert.equal(rpcs.length, 2);
    assert.equal(rpcs[1].p_import_id, rpcs[0].p_import_id);
    assert.deepEqual(rpcs[1].p_rows, rpcs[0].p_rows);
    assert.deepEqual([rpcs[0].p_source_type, rpcs[0].p_source_name, rpcs[0].p_project_id, rpcs[0].p_building_id], ['xlsx', 'consumi.xlsx', 'p', 'b']);
    assert.deepEqual(rpcs[0].p_rows.map(row => [row.source_row, row.unit_label, row.amount, row.period_label]), [['AFS!B2', 'A1', '12.5', '23/24'], ['AFS!B3', 'A2', '7', '23/24']]);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].importId, rpcs[0].p_import_id);
    assert.equal(uploads[0].file.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.ok(walk(root).some(node => node.tagName === 'h1' && node.textContent === 'consumi.xlsx'));
    assert.match(walk(root).find(node => node.attributes['data-review-status'] !== undefined).textContent, /^Bozza creata con 2 righe/);
  } finally { delete globalThis.document; delete globalThis.Option; }
});
