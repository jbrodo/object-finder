import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AssignUnits } from './AssignUnits'
import type { ReviewRow } from './EditDraftRow'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const base: ReviewRow = { id: 'r1', source_row: 'F!A2', source_unit_label: 'A1', source_period_label: '2025', source_amount: '23', source_warnings: [], unit_id: null, kind: 'cold', period_start: null, period_end: null, amount: '23' }
function setup(onSaved = vi.fn(), onReload = vi.fn(), canCreate = false) {
  render(<AssignUnits rows={[base, { ...base, id: 'r2' }]} units={[{ id: 'u1', label: 'A1', section: '' }]} config={{ url: 'https://test.example', key: 'key' }} token="token" projectId="p" buildingId="b" draftId="d" canCreate={canCreate} onSaved={onSaved} onReload={onReload} onCancel={() => {}} onExpired={() => {}} />)
  return { onSaved, onReload }
}
it('propone la corrispondenza e collega tutte le righe della stessa etichetta', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response(JSON.stringify([{ id: 'r1', unit_id: 'u1' }, { id: 'r2', unit_id: 'u1' }])) })
  vi.stubGlobal('fetch', fetchMock); const { onSaved } = setup()
  expect(screen.getByLabelText('Appartamento')).toHaveValue('u1')
  fireEvent.click(screen.getByRole('button', { name: /Collega 2 righe/ }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(fetchMock.mock.calls[0][0]).toContain('source_unit_label=eq.A1')
  expect(fetchMock.mock.calls[0][0]).toContain('building_id=eq.b')
})
it('ricarica dopo una risposta parziale', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{ id: 'r1', unit_id: 'u1' }]))))
  const { onSaved, onReload } = setup(); fireEvent.click(screen.getByRole('button', { name: /Collega 2 righe/ }))
  await waitFor(() => expect(onReload).toHaveBeenCalled()); expect(onSaved).not.toHaveBeenCalled()
})
it('crea un appartamento mancante solo se autorizzato e poi collega le righe', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => new Response(JSON.stringify(args[0].includes('/water_units') ? [{ id: 'new-id', label: 'B1', section: '' }] : [{ id: 'r1', unit_id: 'new-id' }])))
  vi.stubGlobal('fetch', fetchMock); const onSaved = vi.fn()
  const props = { rows: [{ ...base, source_unit_label: 'B1' }], units: [], config: { url: 'https://test.example', key: 'key' }, token: 'token', projectId: 'p', buildingId: 'b', draftId: 'd', onSaved, onReload: vi.fn(), onCancel: vi.fn(), onExpired: vi.fn() }
  const view = render(<AssignUnits {...props} canCreate={false} />)
  expect(screen.queryByRole('option', { name: /Nuovo appartamento/ })).not.toBeInTheDocument()
  view.unmount(); render(<AssignUnits {...props} canCreate />)
  expect(screen.getByRole('option', { name: /Nuovo appartamento/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Collega 1 riga/ }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(fetchMock.mock.calls).toHaveLength(2)
  expect(fetchMock.mock.calls[0][1]?.method).toBe('POST')
  expect(fetchMock.mock.calls[1][1]?.method).toBe('PATCH')
})
