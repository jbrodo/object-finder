import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DraftsView } from './DraftsView'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('elenca le bozze e mostra i dettagli in sola lettura senza pubblicare dati', async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    expect(init?.method ?? 'GET').toBe('GET')
    let rows: unknown[] = []
    if (url.includes('/water_imports?')) rows = [{ id: '00000000-0000-0000-0000-000000000001', source_name: 'Letture.xlsx', source_type: 'xlsx', created_by: 'altro', created_at: '2025-01-02T00:00:00Z', confirmed_at: null }]
    else if (url.includes('/water_import_rows?') && url.includes('source_row')) rows = [{ id: 'r', source_row: 'Foglio!F2', source_unit_label: 'A1', source_period_label: '2025', source_amount: '23', kind: 'cold', amount: '23' }]
    else if (url.includes('/water_import_rows?')) rows = [{ import_id: '00000000-0000-0000-0000-000000000001' }]
    return new Response(JSON.stringify(rows), { headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<DraftsView config={{ url: 'https://test.example', key: 'sb_publishable_test' }} token="token" projectId="p" buildingId="b" buildingName="Casa" userId="u" onBack={() => {}} onExpired={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Letture.xlsx/ }))
  expect(await screen.findByText('Foglio!F2')).toBeInTheDocument()
  expect(screen.getByText(/sola lettura/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /modifica/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /assegna periodi/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /escludi riga/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /conferma/i })).not.toBeInTheDocument()
})
