import { describe, expect, it } from 'vitest'
import { canViewWater } from './access'

describe('accesso ai consumi', () => {
  const feature = { project_id: 'p', feature: 'water', enabled: true }
  const grant = { project_id: 'p', user_id: 'u', feature: 'water', permission: 'view' }
  it('richiede funzionalità attiva e permesso view per lo stesso utente e progetto', () => {
    expect(canViewWater([feature], [grant], 'p', 'u')).toBe(true)
    expect(canViewWater([{ ...feature, enabled: false }], [grant], 'p', 'u')).toBe(false)
    expect(canViewWater([feature], [grant], 'p', 'altro')).toBe(false)
    expect(canViewWater([feature], [{ ...grant, permission: 'import' }], 'p', 'u')).toBe(false)
  })
})
