import type { Session } from './api'

const key = (url: string) => `objectfinder.session.${url}`

export function saveSession(session: Session, url: string): void {
  try { sessionStorage.setItem(key(url), JSON.stringify(session)) } catch { /* La pagina funziona anche senza storage. */ }
}
export function clearSession(url: string): void {
  try { sessionStorage.removeItem(key(url)) } catch { /* Storage non disponibile. */ }
}
export function loadSession(url: string, now = Date.now() / 1000): Session | null {
  try {
    const raw = sessionStorage.getItem(key(url))
    if (!raw) return null
    const session = JSON.parse(raw) as Session
    if (typeof session.access_token === 'string' && session.access_token && typeof session.user?.id === 'string' && session.user.id && typeof session.expires_at === 'number' && session.expires_at > now) return session
    clearSession(url)
  } catch { clearSession(url) }
  return null
}
