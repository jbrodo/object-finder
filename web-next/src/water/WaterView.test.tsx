import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { WaterView } from './WaterView'

vi.mock('../site/SiteView', () => ({ SiteView: ({ onSelect }: { onSelect: (id: string | null) => void }) => <button onClick={() => onSelect('a')}>Scala A</button> }))

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('mostra un errore se il caricamento dei consumi fallisce anche quando i condomini sono disponibili', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/buildings?')) return new Response(JSON.stringify([{ id: 'b', name: 'Condominio' }]), { headers: { 'content-range': '0-0/1' } })
    if (url.includes('/water_units?')) return new Response('[]', { headers: { 'content-range': '*/0' } })
    return new Response('{}', { status: 500 })
  }))
  render(<WaterView config={{ url: 'https://test.example', key: 'sb_publishable_test' }} token="token" projectId="p" onExpired={() => {}} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Impossibile caricare i consumi')
})

it('mostra la fonte solo agli utenti con permesso di importazione', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    let rows: unknown[] = []
    if (url.includes('/buildings?')) rows = [{ id: 'b', name: 'Condominio' }]
    else if (url.includes('/water_units?')) rows = [{ id: 'u', label: '1', section: 'A' }]
    else if (url.includes('/water_consumption?')) rows = [{ id: 'r', unit_id: 'u', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: 10, import_row_id: 'ir' }]
    else if (url.includes('/water_import_rows?')) rows = [{ id: 'ir', import_id: 'i', source_row: '2025!F2' }]
    else if (url.includes('/water_imports?')) rows = [{ id: 'i', source_name: 'Letture.xlsx', confirmed_at: '2025-12-31' }]
    return new Response(JSON.stringify(rows), { headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' } })
  }))
  render(<WaterView config={{ url: 'https://test.example', key: 'sb_publishable_test' }} token="token" projectId="p" canImport onExpired={() => {}} />)
  expect(await screen.findByText('Letture.xlsx')).toBeInTheDocument()
  expect(screen.getByText('Foglio «2025» · cella F2')).toBeInTheDocument()
})

it('filtra i consumi per la sezione collegata alla scala scelta', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    let rows: unknown[] = []
    if (url.includes('/buildings?')) rows = [{ id: 'b', name: 'Condominio', site_model: { version: 1, blocks: [{ id: 'a', label: 'Scala A', section: 'A', floors: 2, footprint: [[0, 0], [8, 0], [8, 8]] }] } }]
    else if (url.includes('/water_units?')) rows = [{ id: 'a1', label: '1', section: 'A' }, { id: 'b1', label: '1', section: 'B' }]
    else if (url.includes('/water_consumption?')) rows = [{ id: 'r1', unit_id: 'a1', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: 10 }, { id: 'r2', unit_id: 'b1', kind: 'cold', period_start: '2025-01-01', period_end: '2025-12-31', amount: 20 }]
    return new Response(JSON.stringify(rows), { headers: { 'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' } })
  }))
  render(<WaterView config={{ url: 'https://test.example', key: 'sb_publishable_test' }} token="token" projectId="p" onExpired={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Scala A' }))
  expect(screen.getByText('1 consumo registrato')).toBeInTheDocument()
  expect(screen.queryByText('20 m³')).not.toBeInTheDocument()
})
