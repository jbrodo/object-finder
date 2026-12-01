import type { PublicConfig } from './config'

export type User = { id: string; email?: string }
export type Session = { access_token: string; user: User; expires_at: number }

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) { super(message) }
}

export function createApi(config: PublicConfig, getToken: () => string | null) {
  async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const token = getToken()
    const headers = new Headers(options.headers)
    headers.set('apikey', config.key)
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const response = await fetch(config.url + path, { ...options, headers, redirect: 'error' })
    if (!response.ok) {
      let code: string | undefined
      try { const detail: unknown = await response.json(); if (detail && typeof detail === 'object' && 'code' in detail && typeof detail.code === 'string') code = detail.code } catch { /* Non-JSON errors have no database code. */ }
      const message = path.startsWith('/auth/') && [400, 401].includes(response.status)
        ? 'Accesso non riuscito. Controlla email e password.'
        : response.status === 401 && token ? 'Sessione scaduta. Accedi di nuovo.' : 'Non è stato possibile caricare i dati. Riprova.'
      throw new ApiError(message, response.status, code)
    }
    if (response.status === 204) return null as T
    const body = await response.text()
    return (body ? JSON.parse(body) : null) as T
  }
  return {
    request,
    async allRows<T>(table: string, filters: Record<string, string> = {}): Promise<T[]> {
      const result: T[] = []
      let offset = 0
      while (offset < 20_000) {
        const query = new URLSearchParams({ ...filters, limit: '500', offset: String(offset) })
        const token = getToken()
        const headers = new Headers({ apikey: config.key, Prefer: 'count=exact' })
        if (token) headers.set('Authorization', `Bearer ${token}`)
        const response = await fetch(`${config.url}/rest/v1/${table}?${query}`, { headers, redirect: 'error' })
        if (!response.ok) throw new ApiError(response.status === 401 && token ? 'Sessione scaduta. Accedi di nuovo.' : 'Non è stato possibile caricare i dati. Riprova.', response.status)
        const count = response.headers.get('content-range')?.match(/\/(\d+)$/)
        if (!count) throw new Error('Impossibile verificare che tutti i dati siano stati caricati.')
        const rows: unknown = await response.json()
        if (!Array.isArray(rows)) throw new Error('Risposta del server non valida.')
        result.push(...rows as T[])
        offset += rows.length
        if (offset >= Number(count[1])) return result
        if (!rows.length) throw new Error('Impossibile completare il caricamento dei dati.')
      }
      throw new Error('Questo condominio ha troppi dati da caricare. Seleziona un altro condominio o contatta un amministratore.')
    },
    async signIn(email: string, password: string): Promise<Session> {
      const session = await request<Session & { expires_in?: number }>('/auth/v1/token?grant_type=password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password }),
      })
      if (!session?.access_token || !session.user?.id) throw new Error('Accesso non riuscito. Riprova.')
      const expiresAt = session.expires_at || (session.expires_in ? Math.floor(Date.now() / 1000) + session.expires_in : 0)
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() / 1000) throw new Error('Accesso non riuscito. Riprova.')
      return { access_token: session.access_token, user: session.user, expires_at: expiresAt }
    },
    acceptInvites: () => request<unknown>('/rest/v1/rpc/accept_my_invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
    signOut: () => request<unknown>('/auth/v1/logout?scope=local', { method: 'POST' }),
  }
}
