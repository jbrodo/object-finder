export function reviewRow(form) {
  const amount = form.amount.trim();
  if (!form.unit_id) return { error: 'Scegli un appartamento.' };
  if (!['cold', 'hot'].includes(form.kind)) return { error: 'Scegli il tipo di acqua.' };
  const periodError = validPeriod(form.period_start, form.period_end);
  if (periodError) return { error: periodError };
  if (!/^\d+(?:[.,]\d{1,3})?$/.test(amount) || Number(amount.replace(',', '.')) >= 1e9) return { error: 'Inserisci un consumo non negativo con al massimo tre decimali.' };
  return { value: { unit_id: form.unit_id, kind: form.kind, period_start: form.period_start, period_end: form.period_end, amount: amount.replace(',', '.') } };
}

export function canReview(grants, project, user, action) {
  return grants.some(g => g.project_id === project && g.user_id === user && g.feature === 'water' && g.permission === action);
}

export function validPeriod(start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return 'Inserisci entrambe le date del periodo.';
  const validDate = value => { const d = new Date(value + 'T00:00:00Z'); return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value; };
  if (!validDate(start) || !validDate(end) || start > end) return 'Controlla le date: la fine deve seguire l’inizio.';
  return null;
}

// Rows grouped by the period label read from the source, in first-appearance order. A label such
// as "23/24" does not define dates: the reviewer assigns them once for the whole group.
export function periodGroups(rows) {
  const groups = new Map();
  for (const row of rows) {
    const label = row.source_period_label ?? '';
    if (!groups.has(label)) groups.set(label, { label, rows: [] });
    groups.get(label).rows.push(row);
  }
  return [...groups.values()].map(group => {
    const dated = group.rows.filter(row => row.period_start && row.period_end);
    const ranges = new Set(dated.map(row => `${row.period_start}/${row.period_end}`));
    const [start, end] = ranges.size === 1 ? [...ranges][0].split('/') : ['', ''];
    return { ...group, missing: group.rows.length - dated.length, mixed: ranges.size > 1, start, end };
  });
}

export const NEW_UNIT = '__new__';
const unitKey = value => String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

// Rows grouped by the unit label read from the source, with a proposed link: the only existing
// unit whose label matches (ignoring case and spaces), or a new unit. Possible totals («Z») and
// ambiguous labels get no proposal: the reviewer decides.
export function unitGroups(rows, units, { canCreate = false } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const label = row.source_unit_label ?? '';
    if (!groups.has(label)) groups.set(label, { label, rows: [] });
    groups.get(label).rows.push(row);
  }
  return [...groups.values()].map(group => {
    const linked = new Set(group.rows.map(row => row.unit_id || ''));
    const current = linked.size === 1 ? [...linked][0] : '';
    const matches = units.filter(unit => unitKey(unit.label) === unitKey(group.label) && unitKey(group.label));
    const placeholder = group.rows.some(row => (row.source_warnings ?? []).includes('possible_aggregate_or_placeholder'));
    const creatable = canCreate && !placeholder && !matches.length && [...group.label.trim()].length >= 1 && [...group.label.trim()].length <= 120;
    let proposal = '', reason;
    if (current) { proposal = current; reason = 'linked'; }
    else if (linked.size > 1) reason = 'mixed';
    else if (placeholder) reason = 'placeholder';
    else if (matches.length === 1) { proposal = matches[0].id; reason = 'match'; }
    else if (matches.length > 1) reason = 'ambiguous';
    else if (creatable) { proposal = NEW_UNIT; reason = 'new'; }
    else reason = 'none';
    return { ...group, current, missing: group.rows.filter(row => !row.unit_id).length, proposal, reason, creatable };
  });
}

// What applying a selection per label would change: rows to relink and labels needing a new unit.
export function unitChanges(groups, selection) {
  const changes = [];
  for (const group of groups) {
    const choice = selection.get(group.label) ?? '';
    if (!choice || (choice !== NEW_UNIT && group.rows.every(row => row.unit_id === choice))) continue;
    if (choice === NEW_UNIT && !group.creatable) continue;
    changes.push({ label: group.label, choice, rows: group.rows, replaced: group.rows.filter(row => row.unit_id && row.unit_id !== choice).length });
  }
  return changes;
}

const formatM3 = value => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 3 }).format(value);
const formatDay = value => value ? value.split('-').reverse().join('/') : '';

// What a confirmation publishes: shown before confirming and again as the receipt.
export function publishSummary(rows) {
  const units = new Set(rows.map(row => row.unit_id).filter(Boolean)).size;
  const total = kind => rows.filter(row => !kind || row.kind === kind).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const starts = rows.map(row => row.period_start).filter(Boolean).sort(), ends = rows.map(row => row.period_end).filter(Boolean).sort();
  const period = starts.length ? `${formatDay(starts[0])} – ${formatDay(ends.at(-1))}` : '';
  const parts = [`${rows.length} ${rows.length === 1 ? 'riga' : 'righe'} per ${units} ${units === 1 ? 'appartamento' : 'appartamenti'}`];
  if (period) parts.push(period);
  const split = ['cold', 'hot'].filter(kind => rows.some(row => row.kind === kind)).map(kind => `${kind === 'cold' ? 'fredda' : 'calda'} ${formatM3(total(kind))}`);
  parts.push(`totale ${formatM3(total())} m³${split.length > 1 ? ` (${split.join(' · ')})` : ''}`);
  return parts.join(' · ');
}

// What still blocks the confirmation, in the order the user should fix it.
export function reviewProgress(rows, { checked, dirty }) {
  const done = rows.filter(row => checked.has(row.id)).length;
  const parts = [`${done} di ${rows.length} ${rows.length === 1 ? 'riga controllata' : 'righe controllate'}`];
  const count = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : null;
  parts.push(count(rows.filter(row => dirty.has(row.id)).length, 'da salvare', 'da salvare'));
  parts.push(count(rows.filter(row => !row.unit_id).length, 'senza appartamento', 'senza appartamento'));
  parts.push(count(rows.filter(row => validPeriod(row.period_start || '', row.period_end || '')).length, 'senza date valide', 'senza date valide'));
  const next = rows.find(row => dirty.has(row.id) || !checked.has(row.id));
  return { text: parts.filter(Boolean).join(' · '), next: next?.id ?? null, complete: rows.length > 0 && done === rows.length && !dirty.size };
}

// Server refusals of confirm_water_import_reviewed (migrations 020, 022), as a cause and a remedy.
export function confirmError(error) {
  switch (error?.code) {
    case '40001': return 'La bozza è cambiata dopo il tuo controllo, forse in un’altra scheda. Ricarica la bozza e controlla di nuovo le righe.';
    case '23505': return 'Esistono già consumi per lo stesso appartamento, tipo di acqua e periodo. Correggi o escludi le righe doppie.';
    case '42501': return 'Non puoi più confermare questa bozza: serve il permesso di modifica dei consumi. Chiedi a un amministratore.';
    case '23514': return 'Alcune righe sono incomplete oppure la bozza è già stata confermata. Ricarica la bozza.';
    default: return 'Impossibile confermare. Controlla la connessione e riprova.';
  }
}

// Which field each extraction warning concerns, so the row can point at it.
export const WARNING_FIELDS = {
  meter_reading_not_consumption: 'amount', invalid_or_missing_amount: 'amount', formula_cached_value: 'amount',
  possible_aggregate_or_placeholder: 'unit', missing_period: 'period',
};

// Drafts waiting in a building, as the importer's button says it: only who created a draft can
// review it, so other people's drafts are counted apart ("1 tua bozza, 2 di altri").
export function draftCount(pending, userId) {
  const mine = pending.filter(d => d.created_by === userId).length; const others = pending.length - mine;
  const parts = [];
  if (mine) parts.push(`${mine} ${mine === 1 ? 'tua bozza' : 'tue bozze'}`);
  if (others) parts.push(`${others} di altri`);
  return parts.join(', ');
}
