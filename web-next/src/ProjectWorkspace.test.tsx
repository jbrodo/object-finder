import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ProjectWorkspace } from './ProjectWorkspace'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('mostra consumi solo se abilitati e autorizzati, con filtri sui dati del condominio', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    let rows: unknown[] = []
    if (url.includes('/project_features?')) rows = [{ project_id: 'p', feature: 'water', enabled: true }]
    else if (url.includes('/project_feature_grants?')) rows = [{ project_id: 'p', user_id: 'u', feature: 'water', permission: 'view' }]
    else if (url.includes('/buildings?')) rows = [{ id: 'b', name: 'Condominio' }]
    else if (url.includes('/water_units?')) rows = [{ id: 'u1', label: '1', section: 'A' }]
    else if (url.includes('/water_consumption?')) rows = [{ id: 'r1', unit_id: 'u1', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: 12.5 }, { id: 'r2', unit_id: 'u1', kind: 'cold', period_start: '2024-01-01', period_end: '2024-12-31', amount: 10 }]
    return new Response(JSON.stringify(rows), { headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' } })
  }))
  render(<ProjectWorkspace config={{ url: 'https://test.example', key: 'sb_publishable_test' }} token="token" projectId="p" userId="u" onExpired={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Consumi d’acqua' }))
  expect(await screen.findByText('12,5 m³')).toBeInTheDocument()
  expect(screen.getByText(/25% in più dello stesso periodo/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Appartamento'), { target: { value: 'u1' } })
  expect(screen.getByRole('heading', { name: 'Andamento per periodo' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Consumo' }))
  expect(screen.getByRole('columnheader', { name: 'Consumo' })).toHaveAttribute('aria-sort', 'descending')
  fireEvent.change(screen.getByLabelText('Acqua'), { target: { value: 'hot' } })
  expect(screen.getByText('Nessun consumo per i filtri selezionati.')).toBeInTheDocument()
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/water_import_rows?'))).toBe(false)
})

it('mostra la gestione di membri e condomini solo ai ruoli autorizzati', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    let rows: unknown[] = []
    if (url.includes('/project_members?')) rows = [{ role: 'admin' }]
    else if (url.includes('/project_features?')) rows = [{ project_id: 'p', feature: 'water', enabled: true }]
    return new Response(JSON.stringify(rows), { headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' } })
  }))
  render(<ProjectWorkspace config={{ url: 'https://test.example', key: 'key' }} token="token" projectId="p" projectName="Casa" userId="u" onExpired={() => {}} />)
  const settings = await screen.findByText('Impostazioni progetto')
  fireEvent.click(settings)
  expect(screen.getByRole('button', { name: 'Modifica progetto' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Condomini' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Membri e permessi' }))
  expect(await screen.findByRole('heading', { name: 'Membri e permessi' })).toBeInTheDocument()
})
