import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { ObjectsView } from './ObjectsView'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('non mostra le risposte tardive del progetto precedente', async () => {
  let resolveOld!: (response: Response) => void
  const old = new Promise<Response>(resolve => { resolveOld = resolve })
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url.includes('/places?')) return Promise.resolve(new Response('[]', { headers: { 'content-range': '*/0' } }))
    if (url.includes('eq.old')) return old
    return Promise.resolve(new Response(JSON.stringify([{ id: 'new', name: 'Nuovo', status: 'active' }]), { headers: { 'content-range': '0-0/1' } }))
  }))
  const config = { url: 'https://test.example', key: 'sb_publishable_test' }
  const expire = () => {}
  const view = render(<ObjectsView key="old" config={config} token="token" projectId="old" onExpired={expire} />)
  view.rerender(<ObjectsView key="new" config={config} token="token" projectId="new" onExpired={expire} />)
  expect(await screen.findByText('Nuovo')).toBeInTheDocument()
  resolveOld(new Response(JSON.stringify([{ id: 'old', name: 'Vecchio', status: 'active' }]), { headers: { 'content-range': '0-0/1' } }))
  await waitFor(() => expect(screen.queryByText('Vecchio')).not.toBeInTheDocument())
})
