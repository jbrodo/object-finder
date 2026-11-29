import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { canViewWater, formatAmount, formatDate, isPublicKey } from './domain.js';
import { sourceRef } from './domain.js';

test('water access requires enabled feature and an explicit user grant', () => {
  const features = [{ project_id: 'p', feature: 'water', enabled: true }];
  const grants = [{ project_id: 'p', user_id: 'u', feature: 'water', permission: 'view' }];
  assert.equal(canViewWater(features, grants, 'p', 'u'), true);
  assert.equal(canViewWater(features, grants, 'p', 'other'), false);
  assert.equal(canViewWater([{ ...features[0], enabled: false }], grants, 'p', 'u'), false);
});
test('configuration rejects secret and service role keys', () => {
  assert.equal(isPublicKey('sb_publishable_abc'), true);
  assert.equal(isPublicKey('sb_secret_abc'), false);
  assert.equal(isPublicKey('header.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature'), false);
});
test('data display preserves missing values and Italian formatting', () => {
  assert.equal(formatAmount(null), '—'); assert.equal(formatAmount('12.5'), '12,5'); assert.equal(formatAmount('57', { minimumFractionDigits: 1 }), '57,0'); assert.equal(formatAmount('1.234', { minimumFractionDigits: 1 }), '1,234');
  assert.equal(formatDate('2024-12-31'), '31/12/2024'); assert.equal(formatDate(null), '—');
});

test('sheet references are written for people', () => {
  assert.equal(sourceRef('25-26 - AFS!F2'), 'Foglio «25-26 - AFS» · cella F2');
  assert.equal(sourceRef('pagina 1 · riga 3'), 'pagina 1 · riga 3');
  assert.equal(sourceRef(null), '');
});

import { seasonSummary, sortRows } from './domain.js';
const units = [{ id: 'u1', section: 'A', label: '1' }, { id: 'u2', section: 'A', label: '2' }, { id: 'u10', section: 'A', label: '10' }];
const rows = [
  { id: 1, unit_id: 'u1', kind: 'cold', period_start: '2025-10-01', period_end: '2026-04-30', amount: '12.1' },
  { id: 2, unit_id: 'u1', kind: 'hot', period_start: '2025-10-01', period_end: '2026-04-30', amount: '3.2' },
  { id: 3, unit_id: 'u2', kind: 'cold', period_start: '2025-10-01', period_end: '2026-04-30', amount: '0.2' },
  { id: 4, unit_id: 'u10', kind: 'cold', period_start: '2024-10-01', period_end: '2025-04-30', amount: '40' },
];

test('the season summary totals the latest period and names apartments without a value', () => {
  const summary = seasonSummary(rows, units);
  assert.deepEqual([summary.start, summary.end, summary.cold, summary.hot], ['2025-10-01', '2026-04-30', 12.3, 3.2]);
  assert.deepEqual([summary.covered, summary.units, summary.missing], [2, 3, ['A · 10']]);
  assert.equal(seasonSummary([], units), null);
});

test('the table sorts by apartment in natural order, by period or by amount', () => {
  assert.deepEqual(sortRows(rows, units, { key: 'unit', dir: 'asc' }).map(r => r.id), [1, 2, 3, 4]);
  assert.deepEqual(sortRows(rows, units, { key: 'unit', dir: 'desc' }).map(r => r.unit_id)[0], 'u10');
  assert.deepEqual(sortRows(rows, units, { key: 'amount', dir: 'desc' }).map(r => r.id), [4, 1, 2, 3]);
  assert.equal(sortRows(rows, units).at(-1).id, 4, 'default: most recent period first');
});

import { longDate, userMessage } from './domain.js';
test('people read the app\'s own sentences, never the browser\'s or a bug\'s text', () => {
  assert.equal(userMessage(new Error('Sessione scaduta. Accedi di nuovo.'), 'x'), 'Sessione scaduta. Accedi di nuovo.');
  assert.equal(userMessage(new TypeError('Failed to fetch'), 'x'), 'Connessione non riuscita. Controlla la rete e riprova.');
  assert.equal(userMessage(new TypeError("Cannot read properties of undefined (reading 'id')"), 'Riprova.'), 'Riprova.');
  assert.equal(userMessage(new Error(''), 'Riprova.'), 'Riprova.');
  assert.equal(userMessage(null, 'Riprova.'), 'Riprova.');
});
test('dates are written out in Italian', () => {
  assert.equal(longDate('2025-10-01'), '1 ottobre 2025');
  assert.equal(longDate(''), '');
});

import { changeText } from './domain.js';
test('the latest period is compared with the same period one year earlier', () => {
  const summary = seasonSummary([...rows, { id: 5, unit_id: 'u1', kind: 'cold', period_start: '2024-10-01', period_end: '2025-04-30', amount: '10' }], units);
  assert.deepEqual([summary.previous.start, summary.previous.cold, summary.previous.hasHot], ['2024-10-01', 50, false]);
  assert.equal(seasonSummary(rows.slice(0, 3), units).previous, null);
  assert.equal(changeText(12.3, 10), '23% in più');
  assert.equal(changeText(9, 10), '10% in meno');
  assert.equal(changeText(10, 10), 'come');
  assert.equal(changeText(5, 0), null);
});
