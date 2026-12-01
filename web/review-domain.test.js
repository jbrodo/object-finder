import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { draftCount, reviewRow, canReview, periodGroups, validPeriod, unitGroups, unitChanges, NEW_UNIT } from './review-domain.js';
import { confirmError, publishSummary, reviewProgress } from './review-domain.js';

test('review validation preserves decimals and rejects invalid periods', () => {
  const row = { unit_id: 'x', kind: 'cold', period_start: '2024-01-01', period_end: '2024-12-31', amount: '12,345' };
  assert.equal(reviewRow(row).value.amount, '12.345');
  assert.ok(reviewRow({ ...row, period_end: '2024-02-30' }).error);
  assert.ok(reviewRow({ ...row, period_start: '2025-01-01' }).error);
  assert.ok(reviewRow({ ...row, amount: '1.234,5' }).error);
  assert.ok(reviewRow({ ...row, unit_id: '' }).error);
});
test('permissions are explicit for the project and user', () => {
  const grants = [{ project_id: 'p', user_id: 'u', feature: 'water', permission: 'import' }];
  assert.equal(canReview(grants, 'p', 'u', 'import'), true);
  assert.equal(canReview(grants, 'p', 'u', 'edit'), false);
  assert.equal(canReview(grants, 'p', 'x', 'import'), false);
});

test('rows are grouped by source period label with their current dates', () => {
  const rows = [
    { id: 1, source_period_label: '23/24', period_start: '2023-10-01', period_end: '2024-09-30' },
    { id: 2, source_period_label: '22/23', period_start: null, period_end: null },
    { id: 3, source_period_label: '23/24', period_start: null, period_end: null },
    { id: 4, source_period_label: '', period_start: '2020-01-01', period_end: '2020-12-31' },
    { id: 5, source_period_label: '', period_start: '2021-01-01', period_end: '2021-12-31' },
  ];
  const [current, previous, unlabeled] = periodGroups(rows);
  assert.deepEqual([current.label, current.rows.map(r => r.id), current.missing, current.start, current.end, current.mixed], ['23/24', [1, 3], 1, '2023-10-01', '2024-09-30', false]);
  assert.deepEqual([previous.label, previous.missing, previous.start], ['22/23', 1, '']);
  assert.deepEqual([unlabeled.missing, unlabeled.mixed, unlabeled.start], [0, true, '']);
  assert.equal(validPeriod('2023-10-01', '2024-09-30'), null);
  assert.ok(validPeriod('2024-09-30', '2023-10-01'));
  assert.ok(validPeriod('2023-02-29', '2023-03-01'));
});

test('unit labels are matched to existing units, new units or left to the reviewer', () => {
  const units = [{ id: 'u1', label: 'A1', section: '' }, { id: 'u2', label: 'B 2', section: 'Scala A' }, { id: 'u3', label: 'B 2', section: 'Scala B' }];
  const row = (id, label, extra = {}) => ({ id, source_unit_label: label, unit_id: null, source_warnings: [], ...extra });
  const rows = [row(1, ' a1 '), row(2, ' a1 '), row(3, 'b  2'), row(4, 'C3'), row(5, 'Z', { source_warnings: ['possible_aggregate_or_placeholder'] }),
    row(6, 'D4', { unit_id: 'u1' }), row(7, 'E5', { unit_id: 'u1' }), row(8, 'E5'), row(9, 'x'.repeat(121))];
  const groups = unitGroups(rows, units, { canCreate: true });
  const by = label => groups.find(group => group.label === label);
  assert.deepEqual([by(' a1 ').proposal, by(' a1 ').reason, by(' a1 ').rows.length], ['u1', 'match', 2]);
  assert.deepEqual([by('b  2').proposal, by('b  2').reason], ['', 'ambiguous']);
  assert.deepEqual([by('C3').proposal, by('C3').reason], [NEW_UNIT, 'new']);
  assert.deepEqual([by('Z').proposal, by('Z').reason, by('Z').creatable], ['', 'placeholder', false]);
  assert.deepEqual([by('D4').proposal, by('D4').reason], ['u1', 'linked']);
  assert.deepEqual([by('E5').proposal, by('E5').reason, by('E5').missing], ['', 'mixed', 1]);
  assert.deepEqual([by('x'.repeat(121)).reason, by('x'.repeat(121)).creatable], ['none', false]);
  assert.equal(unitGroups(rows, units).find(group => group.label === 'C3').reason, 'none', 'creation needs the edit permission');

  const selection = new Map(groups.map(group => [group.label, group.proposal]));
  selection.set('D4', 'u2'); selection.set('Z', NEW_UNIT);
  const changes = unitChanges(groups, selection);
  assert.deepEqual(changes.map(change => [change.label, change.choice, change.rows.length, change.replaced]),
    [[' a1 ', 'u1', 2, 0], ['C3', NEW_UNIT, 1, 0], ['D4', 'u2', 1, 1]]);
});

test('the confirmation states what is published and what still blocks it', () => {
  const rows = [
    { id: 'a', unit_id: 'u1', kind: 'cold', period_start: '2025-10-01', period_end: '2026-04-30', amount: '12.5' },
    { id: 'b', unit_id: 'u1', kind: 'hot', period_start: '2025-10-01', period_end: '2026-04-30', amount: '8.2' },
    { id: 'c', unit_id: 'u2', kind: 'cold', period_start: '2024-10-01', period_end: '2025-04-30', amount: '3' },
  ];
  assert.equal(publishSummary(rows), '3 righe per 2 appartamenti · 01/10/2024 – 30/04/2026 · totale 23,7 m³ (fredda 15,5 · calda 8,2)');
  const pending = reviewProgress([...rows, { id: 'd', unit_id: null, period_start: null, period_end: null }], { checked: new Set(['a']), dirty: new Set(['b']) });
  assert.deepEqual(pending, { text: '1 di 4 righe controllate · 1 da salvare · 1 senza appartamento · 1 senza date valide', next: 'b', complete: false });
  assert.equal(reviewProgress(rows, { checked: new Set(['a', 'b', 'c']), dirty: new Set() }).complete, true);
  assert.match(confirmError({ code: '40001' }), /Ricarica la bozza/);
  assert.match(confirmError({ code: '23505' }), /righe doppie/);
  assert.match(confirmError(new Error('offline')), /connessione/);
});

test('the draft count separates the person\'s own drafts from other people\'s', () => {
  assert.equal(draftCount([{ created_by: 'me' }], 'me'), '1 tua bozza');
  assert.equal(draftCount([{ created_by: 'me' }, { created_by: 'me' }, { created_by: 'x' }], 'me'), '2 tue bozze, 1 di altri');
  assert.equal(draftCount([{ created_by: 'x' }, { created_by: 'y' }], 'me'), '2 di altri');
});
