import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AssignPeriods } from './AssignPeriods'
import type { ReviewRow } from './EditDraftRow'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const base: ReviewRow = { id: 'r1', source_row: 'F!A2', source_unit_label: 'A1', source_period_label: '24/25', source_amount: '23', source_warnings: [], unit_id: null, kind: 'cold', period_start: '2024-01-01', period_end: '2024-12-31', amount: '23' }
function renderForm(onSaved = vi.fn(), onReload = vi.fn()) {
  render(<AssignPeriods rows={[base, { ...base, id: 'r2', period_start: null, period_end: null }]} config={{ url: 'https://test.example', key: 'key' }} token="token" projectId="p" buildingId="b" draftId="d" onSaved={onSaved} onReload={onReload} onCancel={() => {}} onExpired={() => {}} />)
  return { onSaved, onReload }
}
it('chiede conferma prima di sostituire date e applica il periodo alla bozza selezionata', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response(JSON.stringify([{ id: 'r1', period_start: '2025-01-01', period_end: '2025-12-31' }, { id: 'r2', period_start: '2025-01-01', period_end: '2025-12-31' }])) })
  vi.stubGlobal('fetch', fetchMock); const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  const { onSaved } = renderForm()
  fireEvent.change(screen.getByLabelText('Dal'), { target: { value: '2025-01-01' } })
  fireEvent.change(screen.getByLabelText('Al'), { target: { value: '2025-12-31' } })
  fireEvent.click(screen.getByRole('button', { name: /Applica/ }))
  expect(fetchMock).not.toHaveBeenCalled(); expect(confirm).toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /Applica/ }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(fetchMock.mock.calls[0][0]).toContain('import_id=eq.d')
  expect(fetchMock.mock.calls[0][0]).toContain('source_period_label=eq.24%2F25')
})
it('ricarica la bozza se il server aggiorna meno righe del previsto', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{ id: 'r1' }])))); vi.spyOn(window, 'confirm').mockReturnValue(true)
  const { onSaved, onReload } = renderForm()
  fireEvent.change(screen.getByLabelText('Dal'), { target: { value: '2025-01-01' } })
  fireEvent.change(screen.getByLabelText('Al'), { target: { value: '2025-12-31' } })
  fireEvent.click(screen.getByRole('button', { name: /Applica/ }))
  await waitFor(() => expect(onReload).toHaveBeenCalled()); expect(onSaved).not.toHaveBeenCalled()
})
it('tratta una sigla nulla separatamente dalla sigla vuota', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response(JSON.stringify([{ id: 'r1', period_start: '2025-01-01', period_end: '2025-12-31' }])) })
  vi.stubGlobal('fetch', fetchMock)
  const onSaved = vi.fn()
  render(<AssignPeriods rows={[{ ...base, source_period_label: null, period_start: null, period_end: null }, { ...base, id: 'r2', source_period_label: '', period_start: null, period_end: null }]} config={{ url: 'https://test.example', key: 'key' }} token="token" projectId="p" buildingId="b" draftId="d" onSaved={onSaved} onReload={() => {}} onCancel={() => {}} onExpired={() => {}} />)
  fireEvent.change(screen.getByLabelText('Dal'), { target: { value: '2025-01-01' } })
  fireEvent.change(screen.getByLabelText('Al'), { target: { value: '2025-12-31' } })
  fireEvent.click(screen.getByRole('button', { name: /Applica/ }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(fetchMock.mock.calls[0][0]).toContain('source_period_label=is.null')
  expect(onSaved.mock.calls[0][0][1].period_start).toBeNull()
})
