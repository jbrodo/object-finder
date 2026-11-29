import { crumbs, formatDate, KIND_LABELS, longDate, sourceRef, userMessage } from './domain.js';
import { canReview, confirmError, NEW_UNIT, periodGroups, publishSummary, reviewProgress, reviewRow, unitChanges, unitGroups, validPeriod, WARNING_FIELDS } from './review-domain.js';
import { extractWaterCandidates, MAX_ARCHIVE, oversizedFields, readSheetGrid, seasonMismatch, sheetOf, sourceExcerpt, XlsxError } from './xlsx.js';
import { asXlsxFile, buildStagePayload, MAX_DRAFT_ROWS, sheetSummary, sourceName, stageDraft, WARNING_LABELS, warningSummary, XLSX_MIME } from './xlsx-import.js';

const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const uuidFilter = id => `eq.${id}`;

export function createReview({ root, context, allRows, request, uploadDocument, downloadDocument, close, undoDelay = 8000 }) {
  let epoch = 0, draft = null, rows = [], units = [], dirty = new Set(), checked = new Set(), busy = false;
  let documents = [], objectUrls = [];
  let contextSnapshot, showSource = () => {};
  const grids = new Map(); // document id → its sheets, read once per session
  let sheetGrid = null; const rowSlots = new Map(); // phones: the source cells shown inside each row

  // An excluded row disappears at once but is deleted only after a few seconds, so it can be
  // brought back; publishing or leaving completes it first.
  let pendingRemoval = null;
  async function flushRemoval() {
    const item = pendingRemoval; if (!item) return true;
    pendingRemoval = null; clearTimeout(item.timer);
    try {
      const query = new URLSearchParams({ id: uuidFilter(item.row.id), import_id: uuidFilter(item.draftId) });
      const result = await request(`/rest/v1/water_import_rows?${query}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
      if (!Array.isArray(result) || result.length !== 1) throw new Error();
      item.form.remove(); status('Riga esclusa.'); return true;
    } catch { item.restore('Impossibile escludere la riga: è di nuovo nell’elenco. Riprova.'); return false; }
  }
  function hasUnsaved() { return dirty.size > 0; }
  function clearUrls() { for (const url of objectUrls) URL.revokeObjectURL(url); objectUrls = []; }
  function leave() {
    if (busy) { status('Attendi il termine dell’operazione.'); return false; }
    if (hasUnsaved() && !globalThis.confirm('Ci sono modifiche non salvate. Vuoi uscire dalla revisione?')) return false;
    flushRemoval(); epoch++; clearUrls(); dirty.clear(); checked.clear(); root.replaceChildren(); close(); return true;
  }
  function status(text, error = false) {
    const target = root.querySelector('[data-review-status]');
    if (target) { target.textContent = text; target.className = error ? 'review-status error' : 'review-status'; }
  }
  function makeButton(text, handler, className = 'button outlined') {
    const button = el('button', text, className); button.type = 'button'; button.addEventListener('click', handler); return button;
  }
  function createField(labelText, input) {
    const label = el('label', labelText); label.append(input);
    // Date fields repeat the date in words: the browser may show them as mm/dd/yyyy.
    if (input.type === 'date') {
      // Empty, it says the check will appear; filled, it repeats the date in words.
      const words = () => longDate(input.value) || 'La data comparirà qui in parole.';
      // Read by screen readers too: the date in words is the check this hint exists for.
      const echo = el('small', words(), input.value ? 'date-echo' : 'date-echo empty');
      const update = () => { echo.textContent = words(); echo.className = input.value ? 'date-echo' : 'date-echo empty'; };
      input.addEventListener('change', update); input.addEventListener('blur', update);
      label.append(echo);
    }
    return label;
  }
  // File picker in the page's language and style; the native input stays focusable underneath.
  function fileField(labelText, file) {
    const label = el('label', null, 'file-field'); file.className = 'file-input';
    const name = el('span', 'Nessun file scelto', 'file-name');
    label.append(el('span', labelText, 'file-label'), file, el('span', 'Scegli un file', 'button outlined file-button'), name);
    file.addEventListener('change', () => { name.textContent = file.files?.[0]?.name ?? 'Nessun file scelto'; });
    return label;
  }
  function input(type, value) {
    const field = el('input'); field.type = type; field.value = value ?? ''; field.required = true; return field;
  }
  function select(options, value) {
    const field = el('select');
    for (const option of options) field.add(new Option(option.label, option.value));
    field.value = value || ''; field.required = true; return field;
  }
  // One back link per view: the draft goes back to the list, the list back to the dashboard.
  function clearRoot(title, description, trail = [{ label: 'Consumi d’acqua', action: leave }, { label: 'Importazioni' }]) {
    root.replaceChildren();
    root.append(crumbs([{ label: contextSnapshot?.projectName }, ...trail]));
    root.append(el('h1', title));
    root.append(el('p', description, 'review-lead'));
    const message = el('p', '', 'review-status'); message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite'); message.setAttribute('data-review-status', ''); root.append(message);
  }
  async function open() {
    const current = ++epoch; clearUrls(); contextSnapshot = context(); draft = null; dirty.clear(); checked.clear();
    clearRoot('Importazioni da rivedere', `Bozze di ${contextSnapshot.buildingName || 'questo condominio'}: scegline una o importa un file Excel.`); status('Caricamento delle importazioni…');
    const importBox = canReview(contextSnapshot.grants, contextSnapshot.projectId, contextSnapshot.userId, 'import') ? renderImport() : null;
    if (importBox) root.append(importBox);
    try {
      const filter = { project_id: uuidFilter(contextSnapshot.projectId), building_id: uuidFilter(contextSnapshot.buildingId) };
      const [items, allUnits] = await Promise.all([
        allRows('water_imports', { ...filter, select: 'id,source_name,source_type,created_by,created_at,confirmed_at', order: 'created_at.desc,id.asc' }),
        allRows('water_units', { ...filter, select: 'id,label,section', order: 'id.asc' }),
      ]);
      if (current !== epoch) return;
      units = allUnits; status('');
      const pending = items.filter(item => !item.confirmed_at);
      if (importBox && !pending.length) importBox.open = true; // nothing to review: the import is the next step
      if (!pending.length) { root.append(el('div', 'Nessuna importazione da rivedere per questo condominio.', 'empty')); return; }
      // Each draft says when it was created and how many rows it holds; the whole row opens it.
      let counts = new Map();
      try {
        const ids = pending.map(item => item.id).filter(id => /^[0-9a-f-]{36}$/i.test(id));
        const rowsOf = ids.length ? await allRows('water_import_rows', { ...filter, import_id: `in.(${ids.join(',')})`, select: 'import_id' }) : [];
        for (const row of rowsOf) if (row.import_id) counts.set(row.import_id, (counts.get(row.import_id) ?? 0) + 1);
      } catch { counts = new Map(); }
      if (current !== epoch) return;
      const list = el('ul', null, 'draft-list');
      for (const item of pending) {
        const entry = el('li'); const button = makeButton(item.source_name, () => loadDraft(item), 'draft-link');
        const n = counts.get(item.id);
        const meta = [item.created_by === contextSnapshot.userId ? 'Da rivedere' : 'Creata da un altro membro · sola lettura',
          item.created_at ? `creata il ${formatDate(item.created_at.slice(0, 10))}` : null, n ? `${n} ${n === 1 ? 'riga' : 'righe'}` : null].filter(Boolean).join(' · ');
        entry.append(button, el('span', meta, 'draft-meta')); list.append(entry);
      }
      root.append(list);
    } catch { if (current === epoch) status('Impossibile caricare le importazioni. Torna indietro e riprova.', true); }
  }
  async function loadDraft(item) {
    const current = ++epoch; clearUrls(); draft = item; dirty.clear(); checked.clear();
    clearRoot(item.source_name, 'Confronta i dati estratti con il documento originale prima di confermare.', [{ label: 'Consumi d’acqua', action: leave }, { label: 'Importazioni', action: () => {
      if (busy) { status('Attendi il termine dell’operazione.'); return; }
      if (!hasUnsaved() || globalThis.confirm('Ci sono modifiche non salvate. Vuoi tornare all’elenco?')) open();
    } }, { label: item.source_name }]);
    status('Caricamento delle righe…');
    try {
      const filters = { import_id: uuidFilter(item.id), project_id: uuidFilter(contextSnapshot.projectId), building_id: uuidFilter(contextSnapshot.buildingId) };
      const [fetched, files] = await Promise.all([
        allRows('water_import_rows', { ...filters, select: 'id,source_row,source_unit_label,source_period_label,source_amount,source_warnings,unit_id,kind,period_start,period_end,amount', order: 'source_row.asc,id.asc' }),
        allRows('water_import_documents', { ...filters, select: 'id,storage_path,filename,media_type,created_by', order: 'created_at.asc,id.asc' }),
      ]);
      if (current !== epoch) return;
      rows = fetched; documents = files; status(''); renderDraft(); return true;
    } catch { if (current === epoch) status('Impossibile caricare le righe. Torna all’elenco e riprova.', true); return false; }
  }
  function renderDraft() {
    const editable = draft.created_by === contextSnapshot.userId;
    root._syncBulk = null; sheetGrid = null; rowSlots.clear();
    const mayConfirm = editable && canReview(contextSnapshot.grants, contextSnapshot.projectId, contextSnapshot.userId, 'edit');
    if (!editable) root.append(el('p', 'Solo chi ha creato questa bozza può modificarla o confermarla.', 'review-info'));
    else if (!mayConfirm) root.append(el('p', 'Puoi rivedere la bozza, ma per confermare serve anche il permesso di modifica dei consumi.', 'review-info'));
    if (!units.length) root.append(el('p', 'Non ci sono appartamenti in questo condominio. Aggiungine uno per completare la revisione.', 'review-info'));
    const layout = el('div', null, 'review-layout');
    layout.append(renderDocuments(editable));
    const list = el('div', null, 'review-rows');
    if (!rows.length) list.append(el('p', 'Questa bozza non contiene righe. Non può essere confermata.', 'empty'));
    const rowForms = new Map();
    // After a row is checked with Enter, the next row to check gets the focus.
    const goNext = () => {
      const { next: id } = reviewProgress(rows, { checked, dirty }); const form = id && rowForms.get(id); if (!form) return false;
      form.setAttribute('data-collapsed', 'false');
      form.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); form.querySelector?.('select, input')?.focus({ preventScroll: true }); return true;
    };
    // Rows the extraction flagged come first: they are the ones that need a person's judgement.
    const flaggedFirst = (a, b) => Number(Boolean(b.source_warnings?.length)) - Number(Boolean(a.source_warnings?.length));
    rows = rows.slice().sort(flaggedFirst);
    for (const row of rows) {
      const form = renderRow(row, editable, goNext); rowForms.set(row.id, form); list.append(form);
      // The source excerpt follows the row being worked on.
      form.addEventListener('focusin', () => showSource(row));
    }
    if (editable && rows.length) list.prepend(renderBulk(rowForms));
    layout.append(list);
    const progress = el('span', '', 'step-summary'); let reviewStep = null;
    if (editable && rows.length) {
      // Three steps in the order the work is done; only the first unfinished one is open.
      const noUnit = rows.filter(row => !row.unit_id).length;
      const noDates = rows.filter(row => validPeriod(row.period_start || '', row.period_end || '')).length;
      const lines = (n, what) => `${n} ${n === 1 ? 'riga' : 'righe'} ${what}`;
      const steps = [
        step(1, 'Appartamenti', noUnit ? lines(noUnit, 'senza appartamento') : 'Tutte le righe hanno un appartamento', !noUnit,
          renderUnits(mayConfirm), ...(mayConfirm ? [renderCreateUnit()] : [])),
        step(2, 'Periodi', noDates ? lines(noDates, 'senza date') : 'Tutte le righe hanno le date', !noDates, renderPeriods()),
        step(3, 'Controlla le righe', progress, false, layout),
      ];
      const current = steps.find(item => !item._done) ?? steps[2]; current.open = true; reviewStep = steps[2];
      root.append(...steps);
    } else {
      if (mayConfirm) root.append(renderCreateUnit());
      root.append(el('h2', 'Righe della bozza', 'review-rows-title'), layout);
    }
    // Sticky footer: what still blocks the confirmation, a jump to the next row, then a summary
    // of what will be published before anything is sent.
    const footer = el('div', null, 'review-footer');
    const state = el('p', '', 'review-progress'); state.setAttribute('aria-live', 'polite');
    const next = makeButton('Prossima riga', () => { if (reviewStep) reviewStep.open = true; goNext(); }, 'button text');
    // The rows that need judgement, one after the other.
    const nextWarning = () => rows.find(row => !checked.has(row.id) && Array.isArray(row.source_warnings) && row.source_warnings.length);
    const warningButton = makeButton('Prossimo avviso', () => {
      const row = nextWarning(); const form = row && rowForms.get(row.id); if (!form) return;
      if (reviewStep) reviewStep.open = true; form.setAttribute('data-collapsed', 'false');
      form.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); form.querySelector?.('select, input')?.focus({ preventScroll: true });
    }, 'button text');
    const actions = el('div', null, 'review-footer-actions');
    const summary = el('div', null, 'publish-summary'); summary.hidden = true;
    const confirmButton = makeButton('Conferma importazione', () => {
      if (busy || dirty.size || checked.size !== rows.length || !rows.length) return;
      summary.replaceChildren(el('p', `Stai per pubblicare ${publishSummary(rows)}.`), el('p', 'Saranno visibili a chi ha il permesso «Consulta» sui consumi di questo progetto.', 'review-info'));
      const publish = makeButton('Pubblica i consumi', publishRows, 'button primary'); publishButton = publish;
      const cancel = makeButton('Annulla', () => { summary.hidden = true; actions.hidden = false; confirmButton.focus?.(); }, 'button text');
      const buttons = el('div', null, 'publish-actions'); buttons.append(cancel, publish); publishNote.textContent = ''; summary.append(publishNote, buttons);
      summary.hidden = false; actions.hidden = true; publish.focus?.();
    }, 'button primary');
    confirmButton.setAttribute('data-confirm-import', '');
    // Publishing feedback lives in the footer, where the person is looking.
    const publishNote = el('p', '', 'publish-note'); publishNote.tabIndex = -1; let publishButton = null;
    async function publishRows() {
      if (busy) return;
      if (pendingRemoval && !(await flushRemoval())) return;
      busy = true; syncConfirm(); if (publishButton) publishButton.disabled = true;
      publishNote.className = 'publish-note'; publishNote.setAttribute('role', 'status'); publishNote.textContent = 'Pubblicazione in corso…';
      try {
        const snapshot = rows.map(({ id, unit_id, kind, period_start, period_end, amount }) => ({ id, unit_id, kind, period_start, period_end, amount }));
        await request('/rest/v1/rpc/confirm_water_import_reviewed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_id: draft.id, p_rows: snapshot }) });
        const published = publishSummary(rows);
        clearUrls(); dirty.clear(); checked.clear();
        clearRoot('Consumi pubblicati', `Hai pubblicato ${published}. Li vede chi ha il permesso «Consulta».`);
        root.append(makeButton('Vai ai consumi d’acqua', () => { epoch++; close(); }, 'button primary'));
      } catch (error) {
        publishNote.className = 'publish-note error'; publishNote.setAttribute('role', 'alert'); publishNote.textContent = confirmError(error);
        publishNote.focus?.();
      } finally { busy = false; syncConfirm(); if (publishButton) publishButton.disabled = false; }
    }
    actions.append(warningButton, next, confirmButton); footer.append(state, actions, summary); root.append(footer);
    function syncConfirm() {
      const info = reviewProgress(rows, { checked, dirty });
      confirmButton.disabled = !mayConfirm || busy || !info.complete;
      progress.textContent = `${checked.size} di ${rows.length} ${rows.length === 1 ? 'riga controllata' : 'righe controllate'}`;
      state.textContent = !rows.length ? 'Questa bozza non contiene righe.' : info.complete ? 'Tutte le righe sono controllate.' : info.text;
      next.hidden = !info.next || info.complete; warningButton.hidden = !nextWarning();
      root._syncBulk?.();
    }
    root._syncConfirm = syncConfirm; syncConfirm();
    showSource(rows.find(row => row.id === reviewProgress(rows, { checked, dirty }).next) ?? rows[0]);
  }
  function step(number, title, summary, done, ...content) {
    const details = el('details', null, done ? 'review-step done' : 'review-step'); details._done = done;
    const head = el('summary'); head.append(el('h2', `${number} · ${title}`));
    head.append(typeof summary === 'string' ? el('span', summary, 'step-summary') : summary);
    const body = el('div', null, 'review-step-body'); body.append(...content);
    details.append(head, body); return details;
  }
  // The original beside the rows: for an Excel file, the row the value came from with its
  // headings and the cell highlighted; any document can be opened or downloaded below it.
  function renderDocuments(editable) {
    const section = el('section', null, 'review-documents');
    const source = el('div', null, 'source-excerpt'); source.setAttribute('aria-live', 'polite');
    const list = el('div'); const preview = el('div', null, 'document-preview');
    const sheet = documents.find(doc => doc.media_type === XLSX_MIME || /\.xlsx$/i.test(doc.filename ?? ''));
    let current = null, grid = sheet ? grids.get(sheet.id) : null;
    function drawSource() {
      const ready = grid && !(grid instanceof Error) ? grid : null;
      if (ready !== sheetGrid) { sheetGrid = ready; for (const { row, slot } of rowSlots.values()) fillSlot(row, slot); }
      const row = current;
      if (!sheet) { source.replaceChildren(el('h3', 'Documento originale')); return; }
      const title = el('h3', 'Nel foglio Excel');
      if (!row) { source.replaceChildren(title); return; }
      if (grid === undefined || grid === null) { source.replaceChildren(title, el('p', 'Lettura del file originale…', 'review-info')); return; }
      if (grid instanceof Error) { source.replaceChildren(title, el('p', 'Impossibile leggere il file originale: confronta i dati scaricandolo.', 'review-info')); return; }
      const excerpt = sourceExcerpt(grid, row.source_row);
      if (!excerpt) { source.replaceChildren(title, el('p', `La cella ${sourceRef(row.source_row) || 'di questa riga'} non è nel file allegato.`, 'review-info')); return; }
      const table = excerptTable(excerpt); source.replaceChildren(title, table);
      const mismatch = seasonMismatch(excerpt.sheet, sheet.filename);
      if (mismatch) source.append(el('p', `Il foglio indica la stagione ${mismatch.sheet}, il file la ${mismatch.file}: controlla che sia il foglio giusto.`, 'source-note flagged'));
    }
    showSource = row => { current = row ?? null; drawSource(); };
    if (sheet && grid === undefined) {
      grids.set(sheet.id, null); const at = epoch;
      downloadDocument(sheet).then(blob => blob.arrayBuffer()).then(buffer => readSheetGrid(new Uint8Array(buffer)))
        .then(value => { grids.set(sheet.id, value); if (at === epoch) { grid = value; drawSource(); } })
        .catch(error => { grids.set(sheet.id, error instanceof Error ? error : new Error()); if (at === epoch) { grid = grids.get(sheet.id); drawSource(); } });
    }
    async function show(doc) {
      const current = epoch;
      status('Apertura del documento…');
      try {
        const blob = await downloadDocument(doc);
        if (current !== epoch) return;
        clearUrls(); const url = URL.createObjectURL(blob); objectUrls.push(url); preview.replaceChildren();
        if (doc.media_type === 'image/jpeg' || doc.media_type === 'image/png') {
          const img = el('img'); img.src = url; img.alt = `Documento originale: ${doc.filename}`; preview.append(img);
        }
        const link = el('a', 'Scarica documento'); link.href = url; link.download = doc.filename; preview.append(link); status('');
      } catch { if (current === epoch) status('Impossibile aprire il documento. Verifica la connessione e riprova.', true); }
    }
    function renderList() {
      list.replaceChildren();
      if (!documents.length) { list.append(el('p', 'Nessun documento allegato. Puoi confrontare i dati con il file originale separatamente.', 'review-info')); return; }
      for (const doc of documents) list.append(makeButton(doc.filename, () => show(doc), 'button text document-link'));
    }
    renderList(); drawSource(); section.append(source, list, preview);
    if (editable) {
      const more = el('details', null, 'document-attach'); more.append(el('summary', documents.length ? 'Allega un altro documento' : 'Allega il documento originale'));
      more.append(el('p', 'Il file originale può contenere metadati, inclusa la posizione delle foto.', 'review-info'));
      const form = el('form', null, 'document-upload'); const file = el('input'); file.type = 'file'; file.required = true;
      file.accept = 'image/jpeg,image/png,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      form.append(fileField('Allega JPEG, PNG, PDF o XLSX (massimo 6 MB)', file));
      const button = el('button', 'Carica documento', 'button outlined'); button.type = 'submit'; form.append(button);
      form.addEventListener('submit', async event => {
        event.preventDefault(); if (busy || !file.files?.[0]) return;
        busy = true; button.disabled = true; root._syncConfirm(); status('Caricamento del documento…');
        try { const doc = await uploadDocument(file.files[0], contextSnapshot, draft.id); documents.push(doc); renderList(); file.value = ''; file.dispatchEvent?.(new Event('change')); status('Documento caricato.'); }
        catch (error) { status(userMessage(error, 'Caricamento non riuscito. Riprova.'), true); }
        finally { busy = false; button.disabled = false; root._syncConfirm(); }
      });
      more.append(form); section.append(more);
    }
    return section;
  }
  function renderImport() {
    const details = el('details', null, 'xlsx-import'); details.append(el('summary', 'Importa da Excel'));
    details.append(el('p', 'Il file viene letto in questa pagina e diventa una bozza da rivedere: nessun consumo viene registrato finché non confermi. Nella bozza assegnerai appartamenti e date.', 'review-info'));
    details.append(el('p', 'Ogni foglio deve avere la colonna APPARTAMENTO e almeno una tra AFS STAGIONE, ACS STAGIONE, AFS LETTURA e ACS LETTURA (MC); la colonna ANNO, se c’è, indica il periodo.', 'review-info'));
    const form = el('form', null, 'xlsx-import-form');
    const file = el('input'); file.type = 'file'; file.required = true; file.accept = `.xlsx,${XLSX_MIME}`;
    const preview = el('div', null, 'xlsx-preview'); preview.setAttribute('aria-live', 'polite');
    form.append(fileField('File Excel (.xlsx, massimo 6 MB)', file), preview); details.append(form);
    let parsed = null; let reading = 0; let submitDraft = null;
    file.addEventListener('change', async () => {
      const current = ++reading; const chosen = file.files?.[0]; parsed = null; submitDraft = null; preview.replaceChildren();
      if (!chosen) return;
      if (chosen.size > MAX_ARCHIVE) { preview.append(el('p', 'Il file supera 6 MB.', 'inline-error')); return; }
      preview.append(el('p', 'Lettura del file…', 'review-info'));
      try {
        const result = await extractWaterCandidates(new Uint8Array(await chosen.arrayBuffer()));
        if (current !== reading) return;
        parsed = { file: asXlsxFile(chosen), result, importId: crypto.randomUUID(), attempted: false }; renderPreview();
      } catch (error) {
        if (current !== reading) return;
        preview.replaceChildren(el('p', error instanceof XlsxError ? `Impossibile leggere il file: ${error.message}.` : 'Impossibile leggere il file. Controlla che sia un .xlsx.', 'inline-error'));
      }
    });
    function renderPreview() {
      preview.replaceChildren();
      const { result } = parsed; const sheets = sheetSummary(result); const selected = new Set(sheets.map(s => s.name)); const sheetBoxes = [];
      if (!sheets.length) {
        preview.append(el('p', 'Nessuna riga riconosciuta. Servono le colonne APPARTAMENTO e almeno una tra AFS STAGIONE, ACS STAGIONE, AFS LETTURA, ACS LETTURA (MC).', 'inline-error'));
      } else {
        const fieldset = el('fieldset', null, 'xlsx-sheets'); fieldset.append(el('legend', 'Fogli da importare'));
        for (const sheet of sheets) {
          const box = el('input'); box.type = 'checkbox'; box.checked = true; sheetBoxes.push(box);
          box.addEventListener('change', () => { if (box.checked) selected.add(sheet.name); else selected.delete(sheet.name); sync(); });
          const label = createField(`${sheet.name} · ${sheet.rows} ${sheet.rows === 1 ? 'riga' : 'righe'} `, box); label.className = 'verify-row'; fieldset.append(label);
        }
        preview.append(fieldset);
      }
      let acknowledge = null;
      if (result.warnings.length) {
        preview.append(el('p', 'Questi fogli non verranno importati:', 'review-warning'));
        const list = el('ul', null, 'xlsx-skipped');
        for (const warning of result.warnings) list.append(el('li', `${warning.sheet || 'Senza nome'}: ${warning.reason}`));
        preview.append(list);
        acknowledge = el('input'); acknowledge.type = 'checkbox'; acknowledge.addEventListener('change', sync);
        const label = createField('Ho controllato che i fogli esclusi non contengano consumi da importare ', acknowledge); label.className = 'verify-row'; preview.append(label);
      }
      const notes = el('ul', null, 'xlsx-notes'); preview.append(notes);
      const attach = el('input'); attach.type = 'checkbox'; attach.checked = true;
      const attachLabel = createField('Allega il file originale alla bozza (può contenere metadati, ad esempio l’autore) ', attach); attachLabel.className = 'verify-row';
      const error = el('p', '', 'inline-error'); error.setAttribute('role', 'alert');
      const submit = el('button', 'Crea bozza', 'button primary'); submit.type = 'submit';
      if (sheets.length) preview.append(attachLabel, error, submit);
      const chosenRows = () => result.rows.filter(row => selected.has(sheetOf(row)));
      function sync() {
        const rows = chosenRows(); const tooLong = oversizedFields(rows); notes.replaceChildren();
        if (sheets.length) notes.append(el('li', `${rows.length} ${rows.length === 1 ? 'riga selezionata' : 'righe selezionate'}`));
        for (const item of warningSummary(rows)) notes.append(el('li', `${item.count} con ${item.label}`));
        const problem = rows.length > MAX_DRAFT_ROWS ? `Una bozza può contenere al massimo ${MAX_DRAFT_ROWS} righe: deseleziona alcuni fogli.`
          : tooLong.length ? `Testo troppo lungo (oltre 200 caratteri) in ${tooLong.slice(0, 3).join(', ')}${tooLong.length > 3 ? '…' : ''}.` : '';
        error.textContent = problem;
        submit.disabled = busy || !rows.length || !!problem || (acknowledge && !acknowledge.checked);
      }
      submitDraft = async () => {
        sync(); if (submit.disabled) return;
        const rows = chosenRows(); const draftContext = contextSnapshot; const current = epoch;
        busy = true; submit.disabled = true; file.disabled = true; status('Creazione della bozza…');
        // After a first attempt the draft may exist on the server: keep the same rows for the retry.
        parsed.attempted = true; for (const box of sheetBoxes) box.disabled = true;
        let attachNote = '';
        try {
          const payload = buildStagePayload({ rows, projectId: draftContext.projectId, buildingId: draftContext.buildingId, importId: parsed.importId, fileName: parsed.file.name });
          await stageDraft(request, payload);
          if (attach.checked) {
            status('Caricamento del file originale…');
            try { await uploadDocument(parsed.file, draftContext, parsed.importId); }
            catch { attachNote = ' Il file originale non è stato allegato: puoi allegarlo dalla bozza.'; }
          }
        } catch {
          busy = false; file.disabled = false; sync();
          if (current === epoch) status('Impossibile creare la bozza. Controlla la connessione e i permessi, poi riprova: la bozza non verrà duplicata.', true);
          return;
        }
        busy = false;
        if (current !== epoch) return;
        const loaded = await loadDraft({ id: parsed.importId, source_name: sourceName(parsed.file.name), source_type: 'xlsx', created_by: draftContext.userId, confirmed_at: null });
        if (loaded) status(`Bozza creata con ${rows.length} ${rows.length === 1 ? 'riga' : 'righe'}. Assegna appartamenti e date, poi controlla ogni riga.${attachNote}`, !!attachNote);
      };
      sync();
    }
    form.addEventListener('submit', event => { event.preventDefault(); if (submitDraft && !busy) return submitDraft(); });
    return details;
  }
  function redrawDraft(message) {
    clearUrls(); clearRoot(draft.source_name, 'Confronta i dati estratti con il documento originale prima di confermare.');
    renderDraft(); status(message);
  }
  function renderUnits(canCreate) {
    const groups = unitGroups(rows, units, { canCreate });
    const unitName = unit => [unit.section, unit.label].filter(Boolean).join(' · ');
    const details = el('div', null, 'unit-assign');
    details.append(el('p', canCreate
      ? 'Per ogni appartamento letto dal documento è proposto quello con la stessa etichetta oppure un nuovo appartamento. Controlla le proposte e collega tutte le righe in una volta.'
      : 'Per ogni appartamento letto dal documento è proposto quello con la stessa etichetta. Per creare appartamenti nuovi serve il permesso di modifica dei consumi.', 'review-info'));
    const REASONS = { linked: 'già collegato', match: 'stessa etichetta', new: 'non esiste ancora: verrà creato', mixed: 'righe collegate ad appartamenti diversi',
      placeholder: 'forse un totale o un segnaposto: verifica', ambiguous: 'più appartamenti con questa etichetta: scegli', none: 'nessuna corrispondenza: scegli' };
    const selection = new Map(); const list = el('div', null, 'unit-groups');
    const apply = el('button', '', 'button primary'); apply.type = 'button';
    const error = el('p', '', 'inline-error'); error.setAttribute('role', 'alert');
    for (const group of groups) {
      const count = group.rows.length;
      const options = [{ value: '', label: 'Non collegare ora' }, ...units.map(unit => ({ value: unit.id, label: unitName(unit) }))];
      if (group.creatable) options.push({ value: NEW_UNIT, label: `Nuovo appartamento «${group.label.trim().replace(/\s+/g, ' ')}»` });
      const choice = select(options, group.proposal); choice.required = false;
      selection.set(group.label, choice.value);
      choice.addEventListener('change', () => { selection.set(group.label, choice.value); sync(); });
      const item = el('div', null, 'unit-group');
      const heading = el('div', null, 'unit-group-label');
      heading.append(el('strong', group.label ? `«${group.label}»` : 'Senza etichetta'), el('span', `${count} ${count === 1 ? 'riga' : 'righe'} · ${REASONS[group.reason]}`, 'draft-meta'));
      item.append(heading, createField('Appartamento', choice)); list.append(item);
    }
    details.append(list, error, apply);
    function sync() {
      const changes = unitChanges(groups, selection); const total = changes.reduce((sum, change) => sum + change.rows.length, 0);
      apply.textContent = total ? `Collega ${total} ${total === 1 ? 'riga' : 'righe'}` : 'Nessuna modifica da applicare';
      apply.disabled = busy || !total;
    }
    apply.addEventListener('click', async () => {
      if (busy) return;
      error.textContent = '';
      if (hasUnsaved()) { error.textContent = 'Salva le righe modificate prima di collegare gli appartamenti.'; return; }
      const changes = unitChanges(groups, selection); if (!changes.length) return;
      const replaced = changes.reduce((sum, change) => sum + change.replaced, 0);
      if (replaced && !globalThis.confirm(`${replaced} ${replaced === 1 ? 'riga è già collegata' : 'righe sono già collegate'} a un altro appartamento. Sostituire?`)) return;
      const current = epoch; busy = true; apply.disabled = true; root._syncConfirm(); status('Collegamento degli appartamenti…');
      let touched = 0;
      try {
        // Labels that differ only in case or spaces share one new unit.
        const created = new Map(); const fresh = [];
        for (const change of changes.filter(change => change.choice === NEW_UNIT)) {
          const label = change.label.trim().replace(/\s+/g, ' '); const key = label.toUpperCase();
          if (!created.has(key)) { created.set(key, null); fresh.push(label); }
        }
        if (fresh.length) {
          const inserted = await request('/rest/v1/water_units', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
            body: JSON.stringify(fresh.map(label => ({ project_id: contextSnapshot.projectId, building_id: contextSnapshot.buildingId, label, section: '' }))) });
          if (!Array.isArray(inserted) || inserted.length !== fresh.length) throw new Error();
          for (const unit of inserted) { units.push(unit); created.set(unit.label.toUpperCase(), unit.id); }
        }
        for (const change of changes) {
          const unitId = change.choice === NEW_UNIT ? created.get(change.label.trim().replace(/\s+/g, ' ').toUpperCase()) : change.choice;
          if (!unitId) throw new Error();
          const query = new URLSearchParams({ import_id: uuidFilter(draft.id), source_unit_label: `eq.${change.label}`, select: 'id,unit_id' });
          const updated = await request(`/rest/v1/water_import_rows?${query}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
            body: JSON.stringify({ unit_id: unitId }) });
          if (!Array.isArray(updated) || updated.length !== change.rows.length) throw new Error();
          for (const saved of updated) { const row = rows.find(item => item.id === saved.id); if (row) { row.unit_id = saved.unit_id; checked.delete(row.id); } }
          touched += updated.length;
        }
        busy = false;
        if (current !== epoch) return;
        redrawDraft(`${touched} ${touched === 1 ? 'riga collegata' : 'righe collegate'}. Controlla di nuovo le righe interessate.`);
      } catch {
        busy = false;
        if (current !== epoch) return;
        // Part of the work may be saved: reload units and rows from the server.
        try { units = await allRows('water_units', { project_id: uuidFilter(contextSnapshot.projectId), building_id: uuidFilter(contextSnapshot.buildingId), select: 'id,label,section', order: 'id.asc' }); } catch { /* keep local list */ }
        if (await loadDraft(draft)) status('Impossibile completare il collegamento: la bozza è stata ricaricata. Controlla gli appartamenti e riprova.', true);
      }
    });
    sync();
    return details;
  }
  function renderPeriods() {
    const groups = periodGroups(rows);
    const details = el('div', null, 'period-assign');
    details.append(el('p', 'Le sigle del documento, come «23/24», non indicano date precise. Inserisci inizio e fine una volta per tutte le righe con la stessa sigla; puoi comunque correggere le singole righe.', 'review-info'));
    for (const group of groups) {
      const count = group.rows.length; const plural = count === 1 ? 'riga' : 'righe';
      const form = el('form', null, 'period-group');
      const state = group.missing ? `${group.missing} senza date` : group.mixed ? 'date diverse tra le righe' : 'date assegnate';
      form.append(el('h3', group.label ? `Sigla «${group.label}»` : 'Senza sigla'), el('p', `${count} ${plural} · ${state}`, 'draft-meta'));
      const start = input('date', group.start); const end = input('date', group.end);
      const fields = el('div', null, 'period-fields'); fields.append(createField('Dal', start), createField('Al', end));
      const apply = el('button', `Applica a ${count} ${plural}`, 'button outlined'); apply.type = 'submit'; fields.append(apply);
      const error = el('p', '', 'inline-error'); error.setAttribute('role', 'alert');
      form.append(fields, error);
      form.addEventListener('submit', async event => {
        event.preventDefault(); if (busy) return;
        error.textContent = '';
        if (hasUnsaved()) { error.textContent = 'Salva le righe modificate prima di assegnare un periodo.'; return; }
        const problem = validPeriod(start.value, end.value);
        if (problem) { error.textContent = problem; return; }
        const replaced = group.rows.filter(row => row.period_start && row.period_end && (row.period_start !== start.value || row.period_end !== end.value)).length;
        if (replaced && !globalThis.confirm(`${replaced} ${replaced === 1 ? 'riga ha' : 'righe hanno'} già date diverse. Sostituirle?`)) return;
        const current = epoch; busy = true; apply.disabled = true; root._syncConfirm(); status('Assegnazione del periodo…');
        try {
          // One PATCH for the whole label; RLS limits it to this unconfirmed draft of its author.
          const query = new URLSearchParams({ import_id: uuidFilter(draft.id), source_period_label: `eq.${group.label}`, select: 'id,period_start,period_end' });
          const updated = await request(`/rest/v1/water_import_rows?${query}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
            body: JSON.stringify({ period_start: start.value, period_end: end.value }) });
          if (!Array.isArray(updated)) throw new Error();
          if (current !== epoch) return;
          const byId = new Map(updated.map(item => [item.id, item]));
          for (const row of rows) {
            const saved = byId.get(row.id);
            if (saved) { row.period_start = saved.period_start; row.period_end = saved.period_end; checked.delete(row.id); }
          }
          busy = false;
          if (updated.length !== count) { await loadDraft(draft); status('La bozza è cambiata in un’altra scheda: righe ricaricate. Controlla i periodi.', true); return; }
          redrawDraft(`Periodo assegnato a ${count} ${plural}. Controlla di nuovo le righe interessate.`);
        } catch {
          if (current === epoch) { error.textContent = 'Impossibile assegnare il periodo. Riprova.'; status(''); }
        } finally { if (busy) { busy = false; apply.disabled = false; root._syncConfirm?.(); } }
      });
      details.append(form);
    }
    return details;
  }
  function renderCreateUnit() {
    const details = el('details', null, 'add-unit'); details.append(el('summary', 'Aggiungi un appartamento a mano'));
    const form = el('form', null, 'add-unit-form');
    const label = input('text', ''); label.maxLength = 120;
    const section = input('text', ''); section.required = false; section.maxLength = 80;
    form.append(createField('Appartamento', label), createField('Scala (facoltativa)', section));
    const submit = el('button', 'Aggiungi', 'button outlined'); submit.type = 'submit'; form.append(submit);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !label.value.trim()) return;
      if (hasUnsaved()) { status('Salva le righe modificate prima di aggiungere un appartamento.', true); return; }
      busy = true; submit.disabled = true; status('Aggiunta dell’appartamento…');
      try {
        const response = await request('/rest/v1/water_units', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: JSON.stringify({ project_id: contextSnapshot.projectId, building_id: contextSnapshot.buildingId, label: label.value.trim(), section: section.value.trim() }) });
        if (!Array.isArray(response) || response.length !== 1) throw new Error();
        units.push(response[0]); await loadDraft(draft);
      } catch { status('Impossibile aggiungere l’appartamento. Controlla che non esista già e riprova.', true); }
      finally { busy = false; submit.disabled = false; }
    });
    details.append(form); return details;
  }
  // One line per column (letter, heading, value): readable at any width, no sideways scroll. The
  // imported cell is tinted and also labelled, so it does not depend on colour.
  function excerptTable(excerpt) {
    const table = el('table', null, 'sheet-excerpt');
    table.append(el('caption', `Foglio «${excerpt.sheet}» · riga ${excerpt.rowNumber}`));
    const head = el('thead'); const headRow = el('tr');
    for (const label of ['Col.', excerpt.headerNumber ? `Intestazione (riga ${excerpt.headerNumber})` : 'Intestazione', 'Valore']) { const th = el('th', label); th.scope = 'col'; headRow.append(th); }
    head.append(headRow); table.append(head);
    const body = el('tbody');
    excerpt.columns.forEach((col, i) => {
      const isValue = col === excerpt.col; const tr = el('tr', null, isValue ? 'current' : null);
      const th = el('th', col, 'sheet-col'); th.scope = 'row';
      const heading = el('td', excerpt.header[i] || '', 'sheet-heading'); if (isValue) heading.append(el('span', 'importato', 'sheet-tag'));
      tr.append(th, heading, el('td', excerpt.values[i] || '—', excerpt.values[i] ? 'sheet-value' : 'sheet-value empty')); body.append(tr);
    });
    table.append(body); return table;
  }
  // Phones: inside each row, the cells that identify it (staircase, apartment, year) and the
  // imported value; the whole row of the sheet on request.
  function fillSlot(row, slot) {
    const excerpt = sheetGrid ? sourceExcerpt(sheetGrid, row.source_row) : null;
    if (!excerpt) { slot.replaceChildren(); slot.hidden = true; return; }
    const line = el('p', null, 'row-source-line'); line.append(el('span', `Nel foglio, riga ${excerpt.rowNumber}:`, 'row-source-label'));
    excerpt.columns.forEach((col, i) => {
      const isValue = col === excerpt.col;
      if (!isValue && !/^(SCALA|APPARTAMENTO|ANNO|STAGIONE)$/i.test(excerpt.header[i] ?? '')) return;
      const cell = el('span', null, isValue ? 'row-source-cell current' : 'row-source-cell');
      cell.append(el('span', excerpt.header[i] || col, 'row-source-head'), el(isValue ? 'strong' : 'span', excerpt.values[i] || '—'));
      if (isValue) cell.append(el('span', 'importato', 'sheet-tag'));
      line.append(cell);
    });
    const all = el('details', null, 'row-source-all'); all.append(el('summary', 'Tutta la riga del foglio'), excerptTable(excerpt));
    slot.replaceChildren(line, all); slot.hidden = false;
  }
  // Rows the extraction had no doubt about, already complete, can be checked together after a
  // confirmation that names how many; rows with a warning stay one by one.
  function bulkCandidates() {
    return rows.filter(row => !checked.has(row.id) && !dirty.has(row.id)
      && !(Array.isArray(row.source_warnings) && row.source_warnings.length)
      && !reviewRow({ unit_id: row.unit_id ?? '', kind: row.kind ?? '', period_start: row.period_start ?? '', period_end: row.period_end ?? '', amount: row.amount == null ? '' : String(row.amount) }).error);
  }
  function renderBulk(rowForms) {
    const bar = el('div', null, 'review-bulk');
    const text = el('p', '', 'review-bulk-text');
    const mark = makeButton('Segna come controllate le righe senza avvisi', () => {
      const ready = bulkCandidates(); if (busy || !ready.length) return;
      const n = ready.length;
      if (!globalThis.confirm(`Segnare come controllate ${n} ${n === 1 ? 'riga senza avvisi' : 'righe senza avvisi'}? Fallo solo dopo averle confrontate con il documento originale.`)) return;
      for (const row of ready) { checked.add(row.id); rowForms.get(row.id)?._syncVerify?.('Riga controllata insieme alle altre senza avvisi.'); }
      root._syncConfirm();
    }, 'button outlined');
    // Compact view on wide screens: one line of fields per row, the notes only where flagged.
    const compactLabel = el('label', null, 'review-compact'); const compact = el('input'); compact.type = 'checkbox';
    let stored = null; try { stored = globalThis.localStorage?.getItem('objectfinder.review.compact'); } catch { /* storage unavailable */ }
    // Long drafts open compact on wide screens unless the person chose otherwise.
    compact.checked = stored === '1' || (stored == null && rows.length > 10);
    const applyCompact = () => { bar.parentNode?.classList?.toggle('compact', compact.checked); };
    compact.addEventListener('change', () => { applyCompact(); try { globalThis.localStorage?.setItem('objectfinder.review.compact', compact.checked ? '1' : '0'); } catch { /* storage unavailable */ } });
    compactLabel.append(compact, el('span', 'Vista compatta'));
    queueMicrotask?.(applyCompact);
    root._syncBulk = () => {
      const n = bulkCandidates().length;
      text.textContent = n ? `${n} ${n === 1 ? 'riga non ha avvisi ed è completa' : 'righe non hanno avvisi e sono complete'}.` : 'Nessuna riga da segnare in blocco: le righe con avvisi si controllano una per una.';
      mark.hidden = !n;
    };
    bar.append(text, mark, compactLabel); return bar;
  }
  function renderRow(row, editable, goNext = () => false) {
    const form = el('form', null, 'review-row');
    const rowName = sourceRef(row.source_row) || 'Riga importata'; const headingId = `row-${row.id}`;
    const title = el('h3', rowName); title.id = headingId; form.setAttribute('aria-labelledby', headingId);
    const head = el('div', null, 'review-row-heading'); head.append(title);
    // One line says where the row stands; rows with nothing to decide fold to that line.
    const rowStatus = el('span', '', 'row-status');
    const toggle = el('button', '', 'button text row-toggle'); toggle.type = 'button';
    const isCollapsed = () => (form.getAttribute ? form.getAttribute('data-collapsed') : form.attributes?.['data-collapsed']) === 'true';
    const setCollapsed = value => { form.setAttribute('data-collapsed', String(value)); syncToggle(); };
    toggle.addEventListener('click', () => setCollapsed(!isCollapsed()));
    const syncToggle = () => {
      const collapsed = isCollapsed();
      toggle.textContent = collapsed ? 'Apri' : 'Chiudi'; toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.setAttribute('aria-label', `${collapsed ? 'Apri' : 'Chiudi'} ${rowName}`);
    };
    head.append(rowStatus, toggle);
    const slot = el('div', null, 'row-source'); slot.hidden = true; rowSlots.set(row.id, { row, slot }); if (sheetGrid) fillSlot(row, slot);
    form.append(head, slot);
    // Each field shows what the document says next to the value being confirmed; a field with an
    // extraction warning is highlighted and names the reason.
    const warnings = Array.isArray(row.source_warnings) ? row.source_warnings : [];
    const flagged = field => warnings.filter(code => WARNING_FIELDS[code] === field).map(code => WARNING_LABELS[code] ?? code);
    const fields = el('div', null, 'review-fields');
    const unit = select([{ value: '', label: 'Seleziona' }, ...units.map(u => ({ value: u.id, label: [u.section, u.label].filter(Boolean).join(' · ') }))], row.unit_id);
    const kind = select([{ value: '', label: 'Seleziona' }, { value: 'cold', label: KIND_LABELS.cold }, { value: 'hot', label: KIND_LABELS.hot }], row.kind);
    const start = input('date', row.period_start); const end = input('date', row.period_end);
    const amount = input('text', row.amount == null ? '' : String(row.amount).replace('.', ',')); amount.inputMode = 'decimal';
    const entries = [['Appartamento', unit], ['Tipo di acqua', kind], ['Dal', start], ['Al', end], ['Consumo (m³)', amount]];
    const sources = new Map([
      [unit, ['unit', row.source_unit_label]], [start, ['period', row.source_period_label]], [amount, ['amount', row.source_amount]],
    ]);
    for (const [label, field] of entries) {
      field.disabled = !editable; const wrapper = createField(label, field);
      const [key, original] = sources.get(field) ?? [];
      if (key) {
        const reasons = flagged(key); const id = `src-${row.id}-${key}`;
        const note = el('small', `Nel documento: ${original ? `«${original}»` : 'non rilevato'}${reasons.length ? ` · ${reasons.join('; ')}` : ''}`, reasons.length ? 'source-note flagged' : 'source-note');
        note.id = id; field.setAttribute('aria-describedby', id); if (reasons.length) { wrapper.className = 'field-flagged'; field.setAttribute('aria-invalid', 'true'); }
        wrapper.append(note);
      }
      fields.append(wrapper);
    }
    form.append(fields);
    const error = el('p', '', 'inline-error'); error.setAttribute('role', 'alert'); form.append(error);
    const controls = el('div', null, 'review-row-controls');
    // One action per row: it saves the row if it changed, then marks it as checked. Pressing it
    // again on a checked row withdraws the check. Feedback stays inside the row.
    const verify = el('button', '', 'button verify-button'); verify.type = 'submit'; verify.disabled = !editable;
    let advance = false;
    const note = el('p', '', 'row-note'); note.setAttribute('role', 'status');
    const remove = makeButton('Escludi riga', async () => {
      if (busy) return;
      if (pendingRemoval && !(await flushRemoval())) return;
      const index = rows.indexOf(row); const wasChecked = checked.has(row.id); const wasDirty = dirty.has(row.id);
      rows = rows.filter(item => item.id !== row.id); checked.delete(row.id); dirty.delete(row.id);
      const undo = el('div', null, 'undo-row'); undo.setAttribute('role', 'status');
      const restore = message => {
        if (pendingRemoval?.row === row) { clearTimeout(pendingRemoval.timer); pendingRemoval = null; }
        rows.splice(Math.min(index, rows.length), 0, row); if (wasChecked) checked.add(row.id); if (wasDirty) dirty.add(row.id);
        undo.remove(); form.classList?.remove('excluded'); error.textContent = message ?? ''; syncVerify(); root._syncConfirm(); remove.focus?.();
      };
      undo.append(el('span', `Esclusa dalla bozza: ${rowName}.`), makeButton('Annulla', () => restore(), 'button text'));
      form.append(undo); form.classList?.add('excluded'); root._syncConfirm();
      pendingRemoval = { row, form, draftId: draft.id, restore, timer: setTimeout(flushRemoval, undoDelay) };
    }, 'button text remove-row');
    remove.disabled = !editable;
    function syncVerify() {
      const done = checked.has(row.id);
      const warningCount = Array.isArray(row.source_warnings) ? row.source_warnings.length : 0;
      rowStatus.textContent = done ? 'Controllata' : dirty.has(row.id) ? 'Modificata, da salvare' : warningCount ? `${warningCount} ${warningCount === 1 ? 'avviso' : 'avvisi'}` : 'Da controllare';
      rowStatus.className = `row-status ${done ? 'done' : warningCount ? 'warn' : ''}`.trim();
      verify.setAttribute('aria-pressed', String(done));
      verify.textContent = done ? 'Controllata' : dirty.has(row.id) ? 'Salva e segna come controllata' : 'Segna come controllata';
      verify.className = done ? 'button primary verify-button done' : 'button outlined verify-button';
      // The button's name says which row it acts on, for people who move between buttons.
      verify.setAttribute('aria-label', `${verify.textContent}: ${rowName}`); remove.setAttribute('aria-label', `Escludi riga: ${rowName}`);
    }
    form._syncVerify = message => { note.textContent = message ?? ''; syncVerify(); if (checked.has(row.id)) { form.setAttribute('data-collapsed', 'true'); syncToggle(); } };
    controls.append(verify, note, remove); form.append(controls); syncVerify();
    // Folded at first: rows already checked, and complete rows the extraction had no doubt about.
    const complete = !reviewRow({ unit_id: row.unit_id ?? '', kind: row.kind ?? '', period_start: row.period_start ?? '', period_end: row.period_end ?? '', amount: row.amount == null ? '' : String(row.amount) }).error;
    setCollapsed(editable && (checked.has(row.id) || (!(row.source_warnings?.length) && complete)));
    // Enter in a field checks the row (saving it if changed) and moves to the next one.
    form.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !['INPUT', 'SELECT'].includes(event.target?.tagName)) return;
      event.preventDefault(); if (!editable || busy || checked.has(row.id)) { if (checked.has(row.id)) goNext(); return; }
      advance = true; form.requestSubmit?.(verify);
    });
    for (const [, field] of entries) field.addEventListener('input', () => { dirty.add(row.id); checked.delete(row.id); note.textContent = ''; syncVerify(); root._syncConfirm(); });
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (busy) return;
      if (checked.has(row.id)) { checked.delete(row.id); note.textContent = 'Controllo annullato.'; syncVerify(); setCollapsed(false); root._syncConfirm(); return; }
      const result = reviewRow({ unit_id: unit.value, kind: kind.value, period_start: start.value, period_end: end.value, amount: amount.value });
      if (result.error) { error.textContent = result.error; note.textContent = ''; advance = false; return; }
      error.textContent = '';
      if (dirty.has(row.id)) {
        busy = true; verify.disabled = true; remove.disabled = true; note.textContent = 'Salvataggio…';
        for (const [, field] of entries) field.disabled = true;
        root._syncConfirm();
        try {
          const query = new URLSearchParams({ id: uuidFilter(row.id), import_id: uuidFilter(draft.id) });
          const updated = await request(`/rest/v1/water_import_rows?${query}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(result.value) });
          if (!Array.isArray(updated) || updated.length !== 1) throw new Error();
          Object.assign(row, result.value); dirty.delete(row.id);
        } catch { error.textContent = 'Impossibile salvare la riga. Controlla i dati e riprova.'; note.textContent = ''; advance = false; return; }
        finally {
          busy = false; verify.disabled = false; remove.disabled = false;
          for (const [, field] of entries) field.disabled = false;
          syncVerify(); root._syncConfirm();
        }
        note.textContent = 'Riga salvata e controllata.';
      } else note.textContent = 'Riga controllata.';
      checked.add(row.id); syncVerify(); setCollapsed(true); root._syncConfirm();
      if (advance) { advance = false; goNext(); }
    });
    return form;
  }
  return { open, hasUnsaved, isBusy: () => busy, leave, invalidate() { epoch++; clearUrls(); dirty.clear(); checked.clear(); root.replaceChildren(); } };
}
