import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.stubEnv('VITE_SUPABASE_URL', 'https://test.supabase.co')
vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_test')
const { App } = await import('./App')

afterEach(() => { cleanup(); sessionStorage.clear(); vi.unstubAllGlobals() })

it('ripristina la sessione al reload, carica gli oggetti e cancella la sessione al logout', async () => {
  sessionStorage.setItem('objectfinder.session.https://test.supabase.co', JSON.stringify({ access_token: 'token', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1' } }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: 'u1', email: 'test@example.com' }))
    if (url.includes('/auth/v1/logout')) return new Response(null, { status: 204 })
    if (url.includes('/rest/v1/projects')) return new Response(JSON.stringify([{ id: 'p1', name: 'Casa' }]), { headers: { 'content-range': '0-0/1' } })
    if (url.includes('/rest/v1/objects')) return new Response(JSON.stringify([{ id: 'o1', name: 'Trapano', status: 'active', place: 'Garage', notes: 'Batteria carica', latitude: 45, longitude: 9 }]), { headers: { 'content-range': '0-0/1' } })
    if (url.includes('/rest/v1/places')) return new Response('[]', { headers: { 'content-range': '*/0' } })
    if (url.includes('/rest/v1/project_features') || url.includes('/rest/v1/project_feature_grants')) return new Response('[]', { headers: { 'content-range': '*/0' } })
    if (url.includes('/rest/v1/object_photos') || url.includes('/rest/v1/locations')) return new Response('[]', { headers: { 'content-range': '*/0' } })
    throw new Error('Richiesta inattesa')
  }))
  render(<App />)
  expect(await screen.findByText('Trapano')).toBeInTheDocument()
  expect(screen.getByText('Garage')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Trapano/ }))
  expect(screen.getByText('Batteria carica')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Indicazioni/ })).toHaveAttribute('href', expect.stringContaining('45.000000,9.000000'))
  expect(await screen.findByText('Nessuna foto.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Torna agli oggetti' }))
  fireEvent.click(screen.getByRole('button', { name: 'Esci' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accedi' })).toBeInTheDocument())
  expect(sessionStorage.length).toBe(0)
})

it('elimina la sessione se Supabase rifiuta il token salvato', async () => {
  sessionStorage.setItem('objectfinder.session.https://test.supabase.co', JSON.stringify({ access_token: 'expired', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1' } }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Sessione scaduta')
  expect(sessionStorage.length).toBe(0)
})
