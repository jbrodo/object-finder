import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { reviewRow, canReview, periodGroups, validPeriod } from './review-domain.js';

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
