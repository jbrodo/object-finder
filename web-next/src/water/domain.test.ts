import { expect, it } from 'vitest'
import { changeText, seasonSummary, sortRows } from './domain'

it('somma in millesimi il periodo più recente e segnala gli appartamenti mancanti', () => {
  const rows = [
    { unit_id: 'a', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: '0.1' },
    { unit_id: 'b', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: '0.2' },
    { unit_id: 'a', kind: 'hot', period_start: '2024-01-01', period_end: '2024-12-31', amount: '10' },
  ]
  expect(seasonSummary(rows, [{ id: 'a', label: '1', section: 'A' }, { id: 'b', label: '2', section: 'A' }, { id: 'c', label: '3', section: 'A' }])).toEqual({ start: '2025-01-01', end: '2025-12-31', cold: 0.3, hot: null, covered: 2, total: 3, missing: ['A · 3'], previous: { start: '2024-01-01', end: '2024-12-31', cold: null, hot: 10 } })
})

it('confronta soltanto periodi omogenei e non divide per zero', () => {
  expect(changeText(12, 10)).toBe('20% in più')
  expect(changeText(8, 10)).toBe('20% in meno')
  expect(changeText(10, 10)).toBe('come')
  expect(changeText(10, 0)).toBeNull()
})

it('ordina gli appartamenti in ordine naturale senza modificare i dati', () => {
  const rows = [
    { unit_id: 'a', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: 2 },
    { unit_id: 'b', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: 1 },
  ]
  const units = [{ id: 'a', label: '10', section: 'A' }, { id: 'b', label: '2', section: 'A' }]
  expect(sortRows(rows, units, 'unit', 'asc').map(row => row.unit_id)).toEqual(['b', 'a'])
  expect(rows[0].unit_id).toBe('a')
})
