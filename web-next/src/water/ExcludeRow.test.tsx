import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ExcludeRow } from './ExcludeRow'
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })
const props = { rowId: 'r', name: 'F!A2', draftId: 'd', projectId: 'p', buildingId: 'b', config: { url: 'https://test.example', key: 'key' }, token: 'token', onPending: vi.fn(), onExcluded: vi.fn(), onReload: vi.fn(), onExpired: vi.fn() }
it('permette di annullare prima di escludere la riga', () => {
  vi.useFakeTimers(); const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
  render(<ExcludeRow {...props} />)
  fireEvent.click(screen.getByRole('button', { name: /Escludi riga/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Annulla esclusione' }))
  act(() => vi.advanceTimersByTime(9000)); expect(fetchMock).not.toHaveBeenCalled()
})
it('elimina solo la riga selezionata dopo il tempo di annullamento', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response(JSON.stringify([{ id: 'r' }])) })
  vi.stubGlobal('fetch', fetchMock); const onExcluded = vi.fn()
  render(<ExcludeRow {...props} delay={0} onExcluded={onExcluded} />)
  fireEvent.click(screen.getByRole('button', { name: /Escludi riga/ }))
  await waitFor(() => expect(onExcluded).toHaveBeenCalled())
  expect(fetchMock.mock.calls[0][0]).toContain('import_id=eq.d'); expect(fetchMock.mock.calls[0][1]?.method).toBe('DELETE')
})
