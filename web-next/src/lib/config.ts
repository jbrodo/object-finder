export type PublicConfig = { url: string; key: string }

export function readConfig(url: string | undefined, key: string | undefined): PublicConfig | null {
  if (!url || !key || key.startsWith('sb_secret_')) return null
  try {
    const parsed = new URL(url)
    if (!(parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)))) return null
    if (parsed.username || parsed.password || parsed.search || parsed.hash || !['', '/'].includes(parsed.pathname)) return null
    if (key.startsWith('eyJ')) {
      const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }
      if (payload.role !== 'anon') return null
    } else if (!key.startsWith('sb_publishable_')) return null
    return { url: parsed.origin, key }
  } catch { return null }
}
