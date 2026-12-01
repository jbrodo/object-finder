import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractWaterCandidates, number, oversizedFields, readSheetGrid, seasonMismatch, seasonOf, sourceExcerpt, XlsxError } from './xlsx.js';
import { zip } from './zip-fixture.js';

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const str = (r, text) => `<c r="${r}" t="inlineStr"><is><t>${text}</t></is></c>`;
function workbook(sheets, shared) {
  const files = {
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook ${NS}><sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.target ?? `worksheets/sheet${i + 1}.xml`}"/>`).join('')}</Relationships>`,
  };
  sheets.forEach((s, i) => { if (s.rows !== undefined) files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet ${NS}><sheetData>${s.rows}</sheetData></worksheet>`; });
  if (shared) files['xl/sharedStrings.xml'] = `<sst ${NS}>${shared.map(t => `<si><t>${t}</t></si>`).join('')}</sst>`;
  return zip(files);
}
const HEADER = `<row r="1">${str('B1', 'APPARTAMENTO')}${str('E1', 'AFS LETTURA')}${str('F1', 'AFS STAGIONE')}<c r="G1" t="s"><v>0</v></c>${str('I1', ' anno ')}</row>`;
const SAMPLE = [
  { name: '21-22 - AFS', rows: HEADER
    + `<row r="2">${str('B2', 'A1')}<c r="E2"><v>120</v></c><c r="F2"><v>12,50</v></c><c r="G2"><v>+007</v></c>${str('I2', '21-22')}</row>`
    + `<row r="3">${str('B3', 'B &amp; C')}<c r="F3"><f>1+1</f><v>2</v></c><c r="G3" t="e"><v>#DIV/0!</v></c></row>`
    + `<row r="4">${str('B4', 'z')}<c r="F4"><v>12.3456</v></c></row>`
    + `<row r="5"><c r="B5"/><c r="F5"><v>9</v></c></row>` },
  { name: 'Note', rows: `<row r="1">${str('A1', 'Altro')}</row>` },
  { name: 'Vuoto', rows: '' },
  { name: 'Mancante' },
];

test('extracts the same candidates as the Python tool for seasonal, reading and flagged cells', async () => {
  const result = await extractWaterCandidates(await workbook(SAMPLE, ['ACS LETTURA (MC)']));
  assert.deepEqual(result.warnings, [
    { sheet: 'Note', reason: 'intestazioni non riconosciute' }, { sheet: 'Vuoto', reason: 'foglio vuoto' }, { sheet: 'Mancante', reason: 'foglio non disponibile' },
  ]);
  const [first, hot] = result.rows;
  assert.deepEqual(first, { source_row: '21-22 - AFS!F2', unit_label: 'A1', kind: 'cold', period_label: '21-22', period_start: null, period_end: null, raw_amount: '12,50', amount: '12.50', warnings: [] });
  assert.deepEqual([hot.kind, hot.amount, hot.raw_amount, hot.warnings], ['hot', null, '+007', ['meter_reading_not_consumption']]);
  assert.equal(result.rows.length, 6);
  assert.equal(result.rows[2].unit_label, 'B & C');
  assert.deepEqual(result.rows[2].warnings, ['missing_period', 'formula_cached_value']);
  assert.deepEqual(result.rows[3].warnings, ['meter_reading_not_consumption', 'invalid_or_missing_amount', 'missing_period']);
  assert.deepEqual(result.rows[4].warnings, ['possible_aggregate_or_placeholder', 'invalid_or_missing_amount', 'missing_period']);
});

test('the Python extractor produces identical output for the same file', async t => {
  if (spawnSync('python3', ['--version']).status !== 0) { t.skip('python3 non disponibile'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'water-xlsx-'));
  try {
    const file = join(dir, 'sample.xlsx'); const bytes = await workbook(SAMPLE, ['ACS LETTURA (MC)']); writeFileSync(file, bytes);
    const python = spawnSync('python3', ['-I', new URL('../backend/scripts/water_xlsx.py', import.meta.url).pathname, file], { encoding: 'utf8' });
    assert.equal(python.status, 0, python.stderr);
    assert.deepEqual(await extractWaterCandidates(bytes), JSON.parse(python.stdout));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('numbers follow the Python decimal rules', () => {
  assert.equal(number(' 007 '), '7'); assert.equal(number('0,5'), '0.5'); assert.equal(number('12.500'), '12.500');
  assert.equal(number('999999999'), '999999999'); assert.equal(number('1000000000'), null);
  for (const bad of ['-1', '1.2345', '1e3', '', '1.234,5', '12 m³']) assert.equal(number(bad), null);
});

test('damaged, foreign or oversized archives are rejected', async () => {
  await assert.rejects(extractWaterCandidates(new TextEncoder().encode('not a zip')), XlsxError);
  await assert.rejects(extractWaterCandidates(await zip({ 'word/document.xml': '<w/>' })), XlsxError);
  const bytes = await workbook(SAMPLE.slice(0, 1)); bytes[40] ^= 0xff;
  await assert.rejects(extractWaterCandidates(bytes), XlsxError);
  await assert.rejects(extractWaterCandidates(new Uint8Array(6 * 1024 * 1024 + 1)), /troppo grande/);
  await assert.rejects(extractWaterCandidates(await zip({ 'xl/workbook.xml': '<!DOCTYPE x [<!ENTITY a "b">]><workbook/>', 'xl/_rels/workbook.xml.rels': '<Relationships/>' })), XlsxError);
});

test('values longer than the database limits are reported before sending', () => {
  const row = { source_row: 'F!A1', unit_label: 'x'.repeat(201), period_label: '', raw_amount: '' };
  assert.deepEqual(oversizedFields([row, { ...row, source_row: 'F!A2', unit_label: 'A1' }]), ['F!A1']);
});

test('shows the original row with its headings and the cell the value came from', async () => {
  const grid = await readSheetGrid(await workbook(SAMPLE, ['ACS LETTURA (MC)']));
  const excerpt = sourceExcerpt(grid, '21-22 - AFS!F2');
  assert.equal(excerpt.sheet, '21-22 - AFS'); assert.equal(excerpt.col, 'F'); assert.equal(excerpt.rowNumber, 2); assert.equal(excerpt.headerNumber, 1);
  assert.deepEqual(excerpt.columns, ['B', 'E', 'F', 'G', 'I']);
  assert.deepEqual(excerpt.header, ['APPARTAMENTO', 'AFS LETTURA', 'AFS STAGIONE', 'ACS LETTURA (MC)', 'anno']);
  assert.deepEqual(excerpt.values, ['A1', '120', '12,50', '+007', '21-22']);
  assert.deepEqual(sourceExcerpt(grid, '21-22 - AFS!F5').values, ['', '', '9', '', '']);
  assert.equal(sourceExcerpt(grid, 'Altro foglio!F2'), null);
  assert.equal(sourceExcerpt(grid, '21-22 - AFS!F99'), null);
});

test('a sheet named for another season than the file is pointed out', () => {
  assert.equal(seasonOf('Ripartizione acqua stagione 2025-26.xlsx'), '25-26');
  assert.equal(seasonOf('21-22 - AFS'), '21-22');
  assert.equal(seasonOf('letture 2025-10-01.xlsx'), null);
  assert.deepEqual(seasonMismatch('21-22 - AFS', 'stagione 2025-26.xlsx'), { sheet: '21-22', file: '25-26' });
  assert.equal(seasonMismatch('25-26 - AFS', 'stagione 2025/2026.xlsx'), null);
  assert.equal(seasonMismatch('AFS', 'stagione 2025-26.xlsx'), null);
});
