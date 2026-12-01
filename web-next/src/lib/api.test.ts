import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApi } from './api'

const config = { url: 'https://example.supabase.co', key: 'sb_publishable_test' }
afterEach(() => vi.unstubAllGlobals())

describe('servizio Supabase', () => {
  it('invia le credenziali e usa la sessione solo quando fornita', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ access_token: 'token', expires_in: 3600, user: { id: 'user' } }), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    let token: string | null = null
    const api = createApi(config, () => token)
    const session = await api.signIn(' a@example.com ', 'password')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: 'a@example.com', password: 'password' })
    expect(fetchMock.mock.calls[0][1].headers.get('Authorization')).toBeNull()
    token = session.access_token
    await api.acceptInvites()
    expect(fetchMock.mock.calls[1][1].headers.get('Authorization')).toBe('Bearer token')
    expect(fetchMock.mock.calls[1][1].redirect).toBe('error')
  })
  it('non espone il dettaglio del server quando il login fallisce', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('secret detail', { status: 400 })))
    await expect(createApi(config, () => null).signIn('a@example.com', 'bad')).rejects.toThrow('Controlla email e password')
  })
  it('carica tutte le pagine e rifiuta conteggi mancanti', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 1 }]), { headers: { 'content-range': '0-0/2' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 2 }]), { headers: { 'content-range': '1-1/2' } }))
      .mockResolvedValueOnce(new Response('[]'))
    vi.stubGlobal('fetch', fetchMock)
    const api = createApi(config, () => 'token')
    expect(await api.allRows('objects', { project_id: 'eq.test' })).toEqual([{ id: 1 }, { id: 2 }])
    expect(fetchMock.mock.calls[1][0]).toContain('offset=1')
    await expect(api.allRows('objects')).rejects.toThrow('verificare che tutti i dati')
  })
})
