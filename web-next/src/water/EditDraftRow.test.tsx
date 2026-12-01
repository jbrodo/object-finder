import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EditDraftRow, type ReviewRow } from './EditDraftRow'
import { canLeave } from '../lib/leaveGuard'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const row: ReviewRow = { id: 'r', source_row: 'F!A2', source_unit_label: 'A1', source_period_label: '2025', source_amount: '23', source_warnings: [], unit_id: null, kind: 'cold', period_start: null, period_end: null, amount: '23' }
function setup(onSaved = vi.fn()) {
  render(<EditDraftRow row={row} units={[{ id: 'u', label: 'A1', section: '' }]} config={{ url: 'https://test.example', key: 'key' }} token="token" projectId="p" buildingId="b" draftId="d" onSaved={onSaved} onCancel={() => {}} onExpired={() => {}} />)
  return onSaved
}
it('valida la riga, protegge le modifiche e salva solo nella bozza corretta', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response(JSON.stringify([{ id: 'r' }])) })
  vi.stubGlobal('fetch', fetchMock)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const saved = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Salva riga' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Scegli un appartamento')
  expect(fetchMock).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Appartamento'), { target: { value: 'u' } })
  fireEvent.change(screen.getByLabelText('Dal'), { target: { value: '2025-01-01' } })
  fireEvent.change(screen.getByLabelText('Al'), { target: { value: '2025-12-31' } })
  expect(canLeave()).toBe(false); expect(confirm).toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Salva riga' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  const [url, options] = fetchMock.mock.calls[0]
  expect(url).toContain('import_id=eq.d'); expect(url).toContain('building_id=eq.b')
  expect(options?.method).toBe('PATCH')
  expect(JSON.parse(String(options?.body))).toMatchObject({ unit_id: 'u', amount: '23', period_start: '2025-01-01' })
})
