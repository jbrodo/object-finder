// Browser port of backend/scripts/water_xlsx.py: same candidates, same warnings. Reads the file
// locally; nothing leaves the page until the user creates the draft.
export const MAX_ARCHIVE = 6 * 1024 * 1024; // also the water-documents bucket limit
const MAX_UNCOMPRESSED = 80 * 1024 * 1024;
const MAX_ROWS = 50000;
const MAX_ENTRIES = 10000;

export class XlsxError extends Error {}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function inflateRaw(data, expected) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(expected); let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > expected) throw new XlsxError('Contenuto compresso non coerente');
      out.set(value, length); length += value.length;
    }
  } catch (error) {
    reader.cancel().catch(() => {});
    throw error instanceof XlsxError ? error : new XlsxError('Archivio danneggiato');
  }
  if (length !== expected) throw new XlsxError('Contenuto compresso non coerente');
  return out;
}

// Central-directory reader for the subset XLSX needs: stored or deflate entries, no ZIP64, no encryption.
export function readZip(bytes) {
  if (bytes.length > MAX_ARCHIVE) throw new XlsxError('File troppo grande');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new XlsxError('Il file non è un XLSX valido');
  const count = view.getUint16(eocd + 10, true); const cdOffset = view.getUint32(eocd + 16, true);
  if (count > MAX_ENTRIES || cdOffset >= bytes.length) throw new XlsxError('Il file non è un XLSX valido');
  const entries = new Map(); let total = 0; let p = cdOffset;
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) throw new XlsxError('Archivio danneggiato');
    const flags = view.getUint16(p + 8, true), method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true), compressed = view.getUint32(p + 20, true), size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true), extra = view.getUint16(p + 30, true), comment = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength));
    if (compressed === 0xffffffff || size === 0xffffffff || local === 0xffffffff) throw new XlsxError('Formato ZIP64 non supportato');
    if (flags & 1) throw new XlsxError('File protetto da password');
    total += size;
    entries.set(name, { method, crc, compressed, size, local });
    p += 46 + nameLength + extra + comment;
  }
  if (total > MAX_UNCOMPRESSED) throw new XlsxError('Contenuto decompresso troppo grande');
  return {
    names: new Set(entries.keys()),
    async read(name) {
      const entry = entries.get(name);
      if (!entry) throw new XlsxError(`Parte mancante: ${name}`);
      const at = entry.local;
      if (at + 30 > bytes.length || view.getUint32(at, true) !== 0x04034b50) throw new XlsxError('Archivio danneggiato');
      const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
      const data = bytes.subarray(start, start + entry.compressed);
      if (start + entry.compressed > bytes.length) throw new XlsxError('Archivio danneggiato');
      let out;
      if (entry.method === 0) { if (entry.compressed !== entry.size) throw new XlsxError('Archivio danneggiato'); out = data; }
      else if (entry.method === 8) out = await inflateRaw(data, entry.size);
      else throw new XlsxError('Metodo di compressione non supportato');
      if (crc32(out) !== entry.crc) throw new XlsxError('Archivio danneggiato');
      return new TextDecoder().decode(out);
    },
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) => e[0] === '#'
    ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e]);
}
const local = name => name.slice(name.indexOf(':') + 1);

// Minimal namespace-agnostic XML tree: elements keep local names; attributes keep their qualified names.
export function parseXml(source) {
  const root = { name: '#root', attrs: {}, children: [], text: '' }; const stack = [root];
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>/g;
  let last = 0, match;
  while ((match = tag.exec(source))) {
    const top = stack[stack.length - 1];
    if (match.index > last) {
      const text = source.slice(last, match.index);
      if (text.includes('<')) throw new XlsxError('XML non valido');
      top.text += decode(text);
    }
    last = tag.lastIndex;
    if (match[5] !== undefined) { top.text += match[5]; continue; }
    if (!match[2]) { if (/^<!DOCTYPE/i.test(match[0])) throw new XlsxError('XML non supportato'); continue; }
    if (match[1]) {
      if (stack.length < 2 || local(top.name) !== local(match[2])) throw new XlsxError('XML non valido');
      stack.pop(); continue;
    }
    const attrs = {};
    for (const [, key, , dq, sq] of match[3].matchAll(/([\w.:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[key] = decode(dq ?? sq);
    const node = { name: local(match[2]), attrs, children: [], text: '' };
    top.children.push(node);
    if (!match[4]) stack.push(node);
  }
  if (stack.length !== 1 || /</.test(source.slice(last))) throw new XlsxError('XML non valido');
  return root;
}
const kids = (node, name) => node?.children.filter(child => child.name === name) ?? [];
const kid = (node, name) => node?.children.find(child => child.name === name);
const allText = node => node.text + node.children.map(allText).join('');
const rId = attrs => Object.entries(attrs).find(([key]) => /^[\w.-]+:id$/.test(key))?.[1];

function cellValue(cell, shared) {
  if (!cell) return '';
  const kind = cell.attrs.t; const value = kid(cell, 'v') ? allText(kid(cell, 'v')) : '';
  if (kind === 's') {
    const index = /^\d+$/.test(value) ? Number(value) : -1;
    if (index < 0 || index >= shared.length) throw new XlsxError('Indice stringa condivisa non valido');
    return shared[index];
  }
  if (kind === 'inlineStr') return kid(cell, 'is') ? allText(kid(cell, 'is')) : '';
  if (kind === 'e') return '';
  return value;
}
const column = cell => (cell?.attrs.r ?? '').match(/^([A-Z]+)[1-9][0-9]*$/)?.[1] ?? null;

// Same rule as water_xlsx.number(): Italian or dotted decimals, at most three digits, Decimal-like output.
export function number(raw) {
  const text = raw.trim();
  if (!/^\+?\d+(?:[.,]\d{1,3})?$/.test(text)) return null;
  const [whole, fraction] = text.replace(/^\+/, '').split(/[.,]/);
  const integer = whole.replace(/^0+(?=\d)/, '');
  if (integer.length > 9) return null;
  return fraction === undefined ? integer : `${integer}.${fraction}`;
}

function normalize(path) {
  const parts = [];
  for (const part of path.split('/')) { if (part === '..') parts.pop(); else if (part && part !== '.') parts.push(part); }
  return parts.join('/');
}

const MEASURES = [['AFS STAGIONE', 'cold', false], ['ACS STAGIONE', 'hot', false], ['AFS LETTURA', 'cold', true], ['ACS LETTURA (MC)', 'hot', true]];

async function openWorkbook(bytes) {
  const zip = readZip(bytes);
  for (const part of ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels']) if (!zip.names.has(part)) throw new XlsxError('Il file non è un XLSX valido');
  const shared = zip.names.has('xl/sharedStrings.xml')
    ? kids(kid(parseXml(await zip.read('xl/sharedStrings.xml')), 'sst'), 'si').map(allText) : [];
  const workbook = kid(parseXml(await zip.read('xl/workbook.xml')), 'workbook');
  const rels = kid(parseXml(await zip.read('xl/_rels/workbook.xml.rels')), 'Relationships');
  const targets = new Map(kids(rels, 'Relationship')
    .filter(r => (r.attrs.Type ?? '').endsWith('/worksheet') && r.attrs.TargetMode !== 'External').map(r => [r.attrs.Id, r.attrs.Target]));
  const sheets = kids(kid(workbook, 'sheets'), 'sheet').map(sheet => {
    const target = targets.get(rId(sheet.attrs)) ?? '';
    return { title: sheet.attrs.name ?? '', path: normalize(target.startsWith('/') ? target : `xl/${target}`) };
  });
  return { zip, shared, sheets };
}

// Every sheet as rows of cells (row number → column letter → text), to show a reviewer the
// original row beside the extracted value.
export async function readSheetGrid(bytes) {
  const { zip, shared, sheets } = await openWorkbook(bytes);
  const grid = new Map(); let count = 0;
  for (const { title, path } of sheets) {
    if (!path.startsWith('xl/worksheets/') || !zip.names.has(path)) continue;
    const rows = new Map();
    for (const row of kids(kid(kid(parseXml(await zip.read(path)), 'worksheet'), 'sheetData'), 'row')) {
      if (++count > MAX_ROWS) throw new XlsxError('Troppe righe nel file');
      const cells = new Map();
      for (const cell of kids(row, 'c')) { const col = column(cell); const value = cellValue(cell, shared).trim(); if (col && value) cells.set(col, value); }
      const number = Number(row.attrs.r ?? kids(row, 'c')[0]?.attrs.r?.match(/\d+$/)?.[0]);
      if (Number.isInteger(number) && cells.size) rows.set(number, cells);
    }
    grid.set(title, rows);
  }
  return grid;
}

export async function extractWaterCandidates(bytes) {
  const { zip, shared, sheets } = await openWorkbook(bytes);
  const result = { rows: [], warnings: [] }; let count = 0;
  for (const { title, path } of sheets) {
    if (!path.startsWith('xl/worksheets/') || !zip.names.has(path)) { result.warnings.push({ sheet: title, reason: 'foglio non disponibile' }); continue; }
    const rows = kids(kid(kid(parseXml(await zip.read(path)), 'worksheet'), 'sheetData'), 'row');
    count += rows.length;
    if (count > MAX_ROWS) throw new XlsxError('Troppe righe nel file');
    if (!rows.length) { result.warnings.push({ sheet: title, reason: 'foglio vuoto' }); continue; }
    const headers = new Map(kids(rows[0], 'c').map(c => [cellValue(c, shared).trim().toUpperCase(), column(c)]));
    let measures = MEASURES.filter(([key]) => headers.get(key)).map(([key, kind, reading]) => [headers.get(key), kind, reading]);
    const direct = new Set(measures.filter(m => !m[2]).map(m => m[1]));
    measures = measures.filter(([, kind, reading]) => !reading || !direct.has(kind));
    if (!headers.get('APPARTAMENTO') || !measures.length) { result.warnings.push({ sheet: title, reason: 'intestazioni non riconosciute' }); continue; }
    for (const row of rows.slice(1)) {
      const cells = new Map(kids(row, 'c').map(c => [column(c), c]));
      const unit = cellValue(cells.get(headers.get('APPARTAMENTO')), shared).trim();
      if (!unit) continue;
      const period = headers.get('ANNO') ? cellValue(cells.get(headers.get('ANNO')), shared).trim() : '';
      for (const [col, kind, reading] of measures) {
        const cell = cells.get(col); const raw = cellValue(cell, shared); const parsed = number(raw);
        const warnings = [];
        if (reading) warnings.push('meter_reading_not_consumption');
        if (unit.toUpperCase() === 'Z') warnings.push('possible_aggregate_or_placeholder');
        if (parsed === null) warnings.push('invalid_or_missing_amount');
        if (!period) warnings.push('missing_period');
        if (cell && kid(cell, 'f')) warnings.push('formula_cached_value');
        const address = cell ? cell.attrs.r : col + (row.attrs.r ?? '?');
        result.rows.push({ source_row: `${title}!${address}`, unit_label: unit, kind, period_label: period, period_start: null,
          period_end: null, raw_amount: raw, amount: reading ? null : parsed, warnings });
      }
    }
  }
  return result;
}

// Limits enforced by water_import_rows (migrations 020 and 021); checked before sending anything.
export function oversizedFields(rows) {
  return rows.filter(row => row.source_row.trim().length < 1 || [...row.source_row].length > 200
    || [row.unit_label, row.period_label, row.raw_amount].some(value => [...value].length > 200)).map(row => row.source_row);
}

export function sheetOf(row) { return row.source_row.slice(0, row.source_row.lastIndexOf('!')); }

const columnIndex = col => [...col].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

// The original row of an extracted value: the sheet's first row as headings, the row itself and
// the cell the value came from. Null when the sheet or row is not in the file.
export function sourceExcerpt(grid, sourceRow) {
  const at = String(sourceRow ?? '').lastIndexOf('!'); if (at < 0 || !grid) return null;
  const sheet = sourceRow.slice(0, at); const match = sourceRow.slice(at + 1).match(/^([A-Z]+)([1-9][0-9]*)$/);
  const rows = grid.get(sheet); if (!match || !rows) return null;
  const [, col, rowText] = match; const rowNumber = Number(rowText);
  const row = rows.get(rowNumber); if (!row) return null;
  const firstNumber = Math.min(...rows.keys()); const header = rowNumber === firstNumber ? new Map() : rows.get(firstNumber);
  const columns = [...new Set([...header.keys(), ...row.keys(), col])].sort((a, b) => columnIndex(a) - columnIndex(b));
  return { sheet, col, rowNumber, headerNumber: rowNumber === firstNumber ? null : firstNumber, columns,
    header: columns.map(c => header.get(c) ?? ''), values: columns.map(c => row.get(c) ?? '') };
}

// "25-26" or "2025-26" in a name: a heating season, the second year right after the first.
export function seasonOf(name) {
  for (const [, a, b] of String(name ?? '').matchAll(/(?<!\d)(?:20)?(\d{2})\s*[-/]\s*(?:20)?(\d{2})(?!\d)/g)) {
    if ((Number(a) + 1) % 100 === Number(b)) return `${a}-${b}`;
  }
  return null;
}

// A sheet named for another season than the file is often an old sheet left in the workbook.
export function seasonMismatch(sheet, fileName) {
  const ofSheet = seasonOf(sheet), ofFile = seasonOf(fileName);
  return ofSheet && ofFile && ofSheet !== ofFile ? { sheet: ofSheet, file: ofFile } : null;
}
