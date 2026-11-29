import { sheetOf } from './xlsx.js';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const MAX_DRAFT_ROWS = 1000; // stage_water_candidates accepts 1–1000 rows

export const WARNING_LABELS = {
  meter_reading_not_consumption: 'letture del contatore: il consumo non è precompilato',
  possible_aggregate_or_placeholder: 'appartamento «Z», forse un totale o un segnaposto',
  invalid_or_missing_amount: 'valore mancante o non numerico',
  missing_period: 'periodo non indicato',
  formula_cached_value: 'valore calcolato da una formula, letto come salvato nel file',
};

export function warningSummary(rows) {
  const counts = new Map();
  for (const row of rows) for (const warning of row.warnings) counts.set(warning, (counts.get(warning) ?? 0) + 1);
  return [...counts].map(([code, count]) => ({ code, count, label: WARNING_LABELS[code] ?? code }));
}

export function sheetSummary(result) {
  const sheets = new Map();
  for (const row of result.rows) sheets.set(sheetOf(row), (sheets.get(sheetOf(row)) ?? 0) + 1);
  return [...sheets].map(([name, rows]) => ({ name, rows }));
}

export function sourceName(name) {
  const trimmed = [...String(name ?? '').trim()].slice(0, 255).join('').trim();
  return trimmed || 'documento.xlsx';
}

export function buildStagePayload({ rows, projectId, buildingId, importId, fileName }) {
  if (!rows.length || rows.length > MAX_DRAFT_ROWS) throw new Error(`Una bozza può contenere da 1 a ${MAX_DRAFT_ROWS} righe.`);
  return { p_import_id: importId, p_project_id: projectId, p_building_id: buildingId,
    p_source_name: sourceName(fileName), p_source_type: 'xlsx', p_rows: rows };
}

// One RPC call is one transaction. If the response is lost, retrying with the same id either
// succeeds or hits the primary key; then the draft is looked up instead of being created twice.
export async function stageDraft(request, payload) {
  try {
    const id = await request('/rest/v1/rpc/stage_water_candidates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (id !== payload.p_import_id) throw new Error('Risposta inattesa dal server.');
    return id;
  } catch (error) {
    let existing;
    try {
      existing = await request(`/rest/v1/water_imports?${new URLSearchParams({ select: 'id', id: `eq.${payload.p_import_id}`, project_id: `eq.${payload.p_project_id}`, building_id: `eq.${payload.p_building_id}` })}`);
    } catch { throw error; }
    if (Array.isArray(existing) && existing.length === 1) return payload.p_import_id;
    throw error;
  }
}

export function asXlsxFile(file) {
  // Some systems report no type, or a generic one, for .xlsx files.
  if (!/\.xlsx$/i.test(file.name ?? '') || !['', 'application/octet-stream'].includes(file.type)) return file;
  return new File([file], file.name, { type: XLSX_MIME });
}
