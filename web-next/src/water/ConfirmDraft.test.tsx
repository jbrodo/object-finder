import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfirmDraft } from './ConfirmDraft'
import type { ReviewRow } from './EditDraftRow'
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const row: ReviewRow = { id: 'r', source_row: 'F!A2', source_unit_label: 'A1', source_period_label: '2025', source_amount: '23', source_warnings: [], unit_id: 'u', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: '23' }
const props = { rows: [row], checked: new Set<string>(), canEdit: true, blocked: false, draftId: 'd', config: { url: 'https://test.example', key: 'key' }, token: 'token', onPublished: vi.fn(), onExpired: vi.fn(), onConflict: vi.fn(), onConfirming: vi.fn() }
it('richiede il controllo di tutte le righe e il riepilogo prima della pubblicazione', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response('1') }); vi.stubGlobal('fetch', fetchMock)
  const onPublished = vi.fn(); const view = render(<ConfirmDraft {...props} onPublished={onPublished} />)
  expect(screen.getByRole('button', { name: 'Conferma importazione' })).toBeDisabled()
  view.rerender(<ConfirmDraft {...props} checked={new Set(['r'])} onPublished={onPublished} />)
  fireEvent.click(screen.getByRole('button', { name: 'Conferma importazione' })); expect(fetchMock).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Pubblica i consumi' }))
  await waitFor(() => expect(onPublished).toHaveBeenCalled())
  expect(fetchMock.mock.calls[0][0]).toContain('/rpc/confirm_water_import_reviewed')
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ p_id: 'd', p_rows: [{ id: 'r', unit_id: 'u', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: '23' }] })
})
it('non consente la conferma senza permesso di modifica', () => {
  render(<ConfirmDraft {...props} checked={new Set(['r'])} canEdit={false} />)
  expect(screen.getByRole('button', { name: 'Conferma importazione' })).toBeDisabled()
})
it('richiede un nuovo controllo quando il database rileva modifiche concorrenti', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: '40001' }), { status: 409 })))
  const onConflict = vi.fn()
  render(<ConfirmDraft {...props} checked={new Set(['r'])} onConflict={onConflict} />)
  fireEvent.click(screen.getByRole('button', { name: 'Conferma importazione' }))
  fireEvent.click(screen.getByRole('button', { name: 'Pubblica i consumi' }))
  await waitFor(() => expect(onConflict).toHaveBeenCalled())
})
