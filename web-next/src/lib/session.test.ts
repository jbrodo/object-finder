import { beforeEach, describe, expect, it } from 'vitest'
import { clearSession, loadSession, saveSession } from './session'

const session = { access_token: 'test-token', user: { id: 'user', email: 'test@example.com' }, expires_at: 2_000 }

describe('sessione della scheda', () => {
  beforeEach(() => sessionStorage.clear())
  it('sopravvive a un ricaricamento e si cancella al logout', () => {
    saveSession(session, 'https://test.example')
    expect(loadSession('https://test.example', 1_000)).toEqual(session)
    clearSession('https://test.example')
    expect(loadSession('https://test.example', 1_000)).toBeNull()
  })
  it('rifiuta sessioni scadute e non condivide sessioni tra progetti Supabase', () => {
    saveSession(session, 'https://test.example')
    expect(loadSession('https://other.example', 1_000)).toBeNull()
    expect(loadSession('https://test.example', 2_000)).toBeNull()
  })
})
