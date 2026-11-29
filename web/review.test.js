import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createReview } from './review.js';
import { sourceRef } from './domain.js';

class Node {
  constructor(tag = '') { this.tagName = tag; this.children = []; this.events = {}; this.attributes = {}; this.value = ''; this.textContent = ''; this.checked = false; this.disabled = false; }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  prepend(...children) { for (const child of children) child.parent = this; this.children.unshift(...children); }
  add(child) { this.append(child); if (this.children.length === 1) this.value = child.value; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, handler) { this.events[name] = handler; }
  querySelector(selector) {
    if (selector === 'select, input') return walk(this).find(node => ['select', 'input'].includes(node.tagName)) || null;
    return walk(this).find(node => selector === '[data-review-status]' && Object.hasOwn(node.attributes, 'data-review-status')) || null;
  }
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
    const verify = walk(form).find(node => node.className?.includes('verify-button'));
    const amount = walk(form).find(node => node.inputMode === 'decimal');
    assert.equal(confirm.disabled, true);
    assert.equal(verify.textContent, 'Segna come controllata');
    amount.value = '12,6'; amount.events.input();
    assert.equal(verify.textContent, 'Salva e segna come controllata');
    await form.events.submit({ preventDefault() {} });
    assert.equal(verify.attributes['aria-pressed'], 'true');
    assert.ok(byText(form, 'Riga salvata e controllata.'));
    assert.equal(confirm.disabled, false);
    assert.ok(byText(root, 'Tutte le righe sono controllate.'));
    await confirm.events.click();
    assert.ok(walk(root).some(node => /Stai per pubblicare 1 riga per 1 appartamento · 01\/01\/2024 – 31\/12\/2024 · totale 12,6 m³/.test(node.textContent)));
    await byText(root, 'Pubblica i consumi').events.click();
    const failure = walk(root).find(node => node.className === 'publish-note error');
    assert.match(failure.textContent, /Controlla la connessione/); assert.equal(failure.attributes.role, 'alert');
    assert.equal(confirm.disabled, false);
    await confirm.events.click();
    await byText(root, 'Pubblica i consumi').events.click();
    assert.equal(requests[0].options.method, 'PATCH');
    const confirmation = JSON.parse(requests[1].options.body);
    assert.equal(confirmation.p_rows[0].amount, '12.6');
    assert.ok(byText(root, 'Consumi pubblicati'));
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
    assert.equal(byText(root, 'Segna come controllata').disabled, true);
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

test('a period is assigned once to every row with the same source label, keeping other checks', async () => {
  globalThis.document = { createElement: tag => new Node(tag) };
  globalThis.Option = class extends Node { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } };
  globalThis.confirm = () => true;
  try {
    const base = { unit_id: 'u1', kind: 'cold', amount: 1, source_warnings: [] };
    const rows = [
      { ...base, id: 'a', source_row: 'AFS!B2', source_period_label: '23/24', period_start: null, period_end: null },
      { ...base, id: 'b', source_row: 'AFS!B3', source_period_label: '23/24', period_start: null, period_end: null },
      { ...base, id: 'c', source_row: 'AFS!B4', source_period_label: '', period_start: '2022-10-01', period_end: '2023-09-30' },
    ];
    const root = new Node('section'); const requests = [];
    const grants = ['view', 'import', 'edit'].map(permission => ({ project_id: 'p', user_id: 'user', feature: 'water', permission }));
    const review = createReview({ root, close() {}, context: () => ({ projectId: 'p', buildingId: 'b', userId: 'user', grants }),
      allRows: async table => ({ water_imports: [{ id: 'd', source_name: 'consumi.xlsx', created_by: 'user', confirmed_at: null }],
        water_units: [{ id: 'u1', label: 'A1', section: '' }], water_import_rows: rows, water_import_documents: [] })[table],
      request: async (path, options) => { requests.push({ path, options }); const body = JSON.parse(options.body);
        return rows.filter(row => row.source_period_label === '23/24').map(row => ({ id: row.id, ...body })); } });
    await review.open(); await byText(root, 'consumi.xlsx').events.click();
    const rowForm = source => walk(root).find(node => node.className === 'review-row' && walk(node).some(child => child.textContent === sourceRef(source)));
    const verifyOf = id => walk(rowForm(rows.find(r => r.id === id).source_row)).find(node => node.className?.includes('verify-button'));
    await rowForm(rows.find(r => r.id === 'c').source_row).events.submit({ preventDefault() {} });
    const group = walk(root).find(node => node.className === 'period-group' && node.children.some(child => child.textContent === 'Sigla «23/24»'));
    assert.ok(byText(group, '2 righe · 2 senza date'));
    const [start, end] = walk(group).filter(node => node.type === 'date');
    start.value = '2024-09-30'; end.value = '2023-10-01';
    await group.events.submit({ preventDefault() {} });
    assert.equal(requests.length, 0, 'invalid period is not sent');
    start.value = '2023-10-01'; end.value = '2024-09-30';
    await group.events.submit({ preventDefault() {} });
    assert.equal(requests.length, 1);
    const url = new URL(requests[0].path, 'http://x');
    assert.deepEqual([url.searchParams.get('import_id'), url.searchParams.get('source_period_label'), requests[0].options.method], ['eq.d', 'eq.23/24', 'PATCH']);
    assert.deepEqual(JSON.parse(requests[0].options.body), { period_start: '2023-10-01', period_end: '2024-09-30' });
    assert.match(walk(root).find(node => node.attributes['data-review-status'] !== undefined).textContent, /^Periodo assegnato a 2 righe/);
    assert.equal(verifyOf('c').attributes['aria-pressed'], 'true', 'check on an untouched row is kept');
    const redrawn = rowForm('AFS!B2');
    assert.deepEqual(walk(redrawn).filter(node => node.type === 'date').map(node => node.value), ['2023-10-01', '2024-09-30']);
    assert.ok(byText(root, '2 righe · date assegnate'));
  } finally { delete globalThis.document; delete globalThis.Option; delete globalThis.confirm; }
});

test('unit labels are linked in bulk, creating missing units once and leaving totals to the reviewer', async () => {
  globalThis.document = { createElement: tag => new Node(tag) };
  globalThis.Option = class extends Node { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } };
  globalThis.confirm = () => true;
  try {
    const base = { kind: 'cold', amount: 1, period_start: '2023-10-01', period_end: '2024-09-30', source_warnings: [], unit_id: null };
    const rows = [
      { ...base, id: 'a', source_row: 'AFS!B2', source_unit_label: 'a1' },
      { ...base, id: 'b', source_row: 'AFS!B3', source_unit_label: 'a1' },
      { ...base, id: 'c', source_row: 'AFS!B4', source_unit_label: 'C3' },
      { ...base, id: 'z', source_row: 'AFS!B5', source_unit_label: 'Z', source_warnings: ['possible_aggregate_or_placeholder'] },
      { ...base, id: 'd', source_row: 'AFS!B6', source_unit_label: 'D4', unit_id: 'u1' },
    ];
    const root = new Node('section'); const requests = [];
    const grants = ['view', 'import', 'edit'].map(permission => ({ project_id: 'p', user_id: 'user', feature: 'water', permission }));
    const review = createReview({ root, close() {}, context: () => ({ projectId: 'p', buildingId: 'b', userId: 'user', grants }),
      allRows: async table => ({ water_imports: [{ id: 'd', source_name: 'consumi.xlsx', created_by: 'user', confirmed_at: null }],
        water_units: [{ id: 'u1', label: 'A1', section: '' }], water_import_rows: rows, water_import_documents: [] })[table],
      request: async (path, options) => {
        requests.push({ path, options }); const body = JSON.parse(options.body);
        if (path === '/rest/v1/water_units') return body.map((unit, i) => ({ id: `new${i}`, ...unit }));
        const label = new URL(path, 'http://x').searchParams.get('source_unit_label').slice(3);
        return rows.filter(row => row.source_unit_label === label).map(row => ({ id: row.id, unit_id: body.unit_id }));
      } });
    await review.open(); await byText(root, 'consumi.xlsx').events.click();
    const rowForm = source => walk(root).find(node => node.className === 'review-row' && walk(node).some(child => child.textContent === sourceRef(source)));
    const zNote = walk(rowForm('AFS!B5')).find(node => node.className === 'source-note flagged');
    assert.equal(zNote.textContent, 'Nel documento: «Z» · appartamento «Z», forse un totale o un segnaposto');
    assert.equal(walk(rowForm('AFS!B5')).find(node => node.attributes?.['aria-describedby'] === zNote.id).attributes['aria-invalid'], 'true');
    await rowForm('AFS!B6').events.submit({ preventDefault() {} });
    assert.equal(walk(rowForm('AFS!B6')).find(node => node.className?.includes('verify-button')).attributes['aria-pressed'], 'true');
    const panel = walk(root).find(node => node.className === 'unit-assign');
    assert.ok(byText(panel, '2 righe · stessa etichetta'));
    assert.ok(byText(panel, '1 riga · non esiste ancora: verrà creato'));
    assert.ok(byText(panel, '1 riga · forse un totale o un segnaposto: verifica'));
    const apply = byText(panel, 'Collega 3 righe');
    assert.equal(apply.disabled, false);
    await apply.events.click();
    assert.deepEqual(requests.map(r => r.options.method), ['POST', 'PATCH', 'PATCH']);
    assert.deepEqual(JSON.parse(requests[0].options.body), [{ project_id: 'p', building_id: 'b', label: 'C3', section: '' }]);
    assert.deepEqual(requests.slice(1).map(r => [new URL(r.path, 'http://x').searchParams.get('source_unit_label'), JSON.parse(r.options.body).unit_id]), [['eq.a1', 'u1'], ['eq.C3', 'new0']]);
    assert.deepEqual(rows.map(row => row.unit_id), ['u1', 'u1', 'new0', null, 'u1']);
    assert.match(walk(root).find(node => node.attributes['data-review-status'] !== undefined).textContent, /^3 righe collegate/);
    assert.equal(walk(rowForm('AFS!B6')).find(node => node.className?.includes('verify-button')).attributes['aria-pressed'], 'true', 'untouched row keeps its check');
    const unitSelect = walk(rowForm('AFS!B4')).find(node => node.tagName === 'select');
    assert.equal(unitSelect.value, 'new0');
    assert.ok(byText(walk(root).find(node => node.className === 'unit-assign'), 'Nessuna modifica da applicare'));
  } finally { delete globalThis.document; delete globalThis.Option; delete globalThis.confirm; }
});

test('rows without warnings are checked together after a confirmation naming how many; Enter checks and moves on', async () => {
  globalThis.document = { createElement: tag => new Node(tag) };
  globalThis.Option = class extends Node { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } };
  const asked = []; globalThis.confirm = message => { asked.push(message); return true; };
  try {
    const base = { unit_id: 'u1', kind: 'cold', amount: '1.5', period_start: '2023-10-01', period_end: '2024-09-30', source_warnings: [] };
    const rows = [
      { ...base, id: 'a', source_row: 'AFS!B2' },
      { ...base, id: 'b', source_row: 'AFS!B3' },
      { ...base, id: 'w', source_row: 'AFS!B4', source_warnings: ['formula_cached_value'] },
      { ...base, id: 'n', source_row: 'AFS!B5', unit_id: null },
    ];
    const root = new Node('section');
    const grants = ['view', 'import', 'edit'].map(permission => ({ project_id: 'p', user_id: 'user', feature: 'water', permission }));
    const review = createReview({ root, close() {}, context: () => ({ projectId: 'p', buildingId: 'b', userId: 'user', grants }),
      allRows: async table => ({ water_imports: [{ id: 'd', source_name: 'consumi.xlsx', created_by: 'user', confirmed_at: null }],
        water_units: [{ id: 'u1', label: 'A1', section: '' }], water_import_rows: rows, water_import_documents: [] })[table],
      request: async () => [] });
    await review.open(); await byText(root, 'consumi.xlsx').events.click();
    const rowForm = source => walk(root).find(node => node.className === 'review-row' && walk(node).some(child => child.textContent === sourceRef(source)));
    const pressed = source => walk(rowForm(source)).find(node => node.className?.includes('verify-button')).attributes['aria-pressed'];
    assert.ok(byText(root, '2 righe non hanno avvisi e sono complete.'));
    const order = walk(root).filter(node => node.className === 'review-row').map(form => walk(form).find(n => n.tagName === 'h3').textContent);
    assert.equal(order[0], sourceRef('AFS!B4'), 'rows with warnings come first');
    const statusOf = source => walk(rowForm(source)).find(n => String(n.className).startsWith('row-status')).textContent;
    assert.equal(statusOf('AFS!B4'), '1 avviso');
    assert.equal(statusOf('AFS!B2'), 'Da controllare');
    assert.equal(rowForm('AFS!B2').attributes['data-collapsed'], 'true', 'a complete row without warnings starts folded');
    assert.equal(rowForm('AFS!B4').attributes['data-collapsed'], 'false', 'a row with a warning starts open');
    assert.ok(byText(root, 'Prossimo avviso'));
    assert.equal(rowForm('AFS!B2').attributes['aria-labelledby'], 'row-a', 'each row form is named by its source cell');
    assert.equal(walk(rowForm('AFS!B2')).find(node => node.className?.includes('verify-button')).attributes['aria-label'], `Segna come controllata: ${sourceRef('AFS!B2')}`);
    byText(root, 'Segna come controllate le righe senza avvisi').events.click();
    assert.match(asked[0], /^Segnare come controllate 2 righe senza avvisi\?/);
    assert.deepEqual(['AFS!B2', 'AFS!B3', 'AFS!B4', 'AFS!B5'].map(pressed), ['true', 'true', 'false', 'false']);
    assert.ok(byText(root, 'Nessuna riga da segnare in blocco: le righe con avvisi si controllano una per una.'));
    // Enter in a field of the row with a warning checks it, then the next row gets the focus.
    let focused = null; const next = rowForm('AFS!B5');
    for (const node of walk(next)) if (node.tagName === 'select' || node.tagName === 'input') node.focus = () => { focused ??= node; };
    const form = rowForm('AFS!B4'); form.requestSubmit = () => form.events.submit({ preventDefault() {} });
    const field = walk(form).find(node => node.tagName === 'input');
    form.events.keydown({ key: 'Enter', target: { tagName: 'INPUT' }, preventDefault() {} }); await new Promise(r => setTimeout(r, 0));
    assert.equal(pressed('AFS!B4'), 'true'); assert.ok(field);
    assert.ok(focused && walk(next).includes(focused), 'focus moves to the next row to check');
  } finally { delete globalThis.document; delete globalThis.Option; delete globalThis.confirm; }
});

test('an excluded row can be brought back before it is deleted', async () => {
  globalThis.document = { createElement: tag => new Node(tag) };
  globalThis.Option = class extends Node { constructor(text, value) { super('option'); this.textContent = text; this.value = value; } };
  try {
    const base = { unit_id: 'u1', kind: 'cold', amount: '1', period_start: '2023-10-01', period_end: '2024-09-30', source_warnings: [] };
    const rows = [{ ...base, id: 'a', source_row: 'AFS!B2' }, { ...base, id: 'b', source_row: 'AFS!B3' }];
    const root = new Node('section'); const deletes = [];
    const grants = ['view', 'import', 'edit'].map(permission => ({ project_id: 'p', user_id: 'user', feature: 'water', permission }));
    const review = createReview({ root, close() {}, undoDelay: 5, context: () => ({ projectId: 'p', buildingId: 'b', userId: 'user', grants }),
      allRows: async table => ({ water_imports: [{ id: 'd', source_name: 'consumi.xlsx', created_by: 'user', confirmed_at: null }],
        water_units: [{ id: 'u1', label: 'A1', section: '' }], water_import_rows: rows, water_import_documents: [] })[table],
      request: async (path, options) => { if (options?.method === 'DELETE') { deletes.push(path); return [{}]; } return []; } });
    await review.open(); await byText(root, 'consumi.xlsx').events.click();
    const rowForm = source => walk(root).find(node => node.className === 'review-row' && walk(node).some(child => child.textContent === sourceRef(source)));
    const form = rowForm('AFS!B2');
    await byText(form, 'Escludi riga').events.click();
    assert.ok(walk(form).some(n => n.textContent === `Esclusa dalla bozza: ${sourceRef('AFS!B2')}.`));
    byText(form, 'Annulla').events.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(deletes.length, 0, 'nothing is deleted after «Annulla»');
    assert.ok(rowForm('AFS!B2'), 'the row is back');
    await byText(form, 'Escludi riga').events.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(deletes.length, 1, 'without «Annulla» the row is deleted after the delay');
    assert.equal(rowForm('AFS!B2'), undefined);
  } finally { delete globalThis.document; delete globalThis.Option; }
});
