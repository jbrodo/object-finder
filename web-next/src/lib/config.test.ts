import { describe, expect, it } from 'vitest'
import { readConfig } from './config'

describe('configurazione pubblica', () => {
  it('accetta URL HTTPS e chiave pubblicabile', () => {
    expect(readConfig('https://example.supabase.co/', 'sb_publishable_example')).toEqual({ url: 'https://example.supabase.co', key: 'sb_publishable_example' })
  })
  it('rifiuta chiavi privilegiate, URL non sicuri e URL con credenziali', () => {
    expect(readConfig('https://example.supabase.co', 'sb_secret_example')).toBeNull()
    expect(readConfig('http://example.com', 'sb_publishable_example')).toBeNull()
    expect(readConfig('https://user:pass@example.com', 'sb_publishable_example')).toBeNull()
  })
})
