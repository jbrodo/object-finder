type Guard = () => 'dirty' | 'busy' | null
const guards = new Set<Guard>()
export function registerLeaveGuard(guard: Guard) { guards.add(guard); return () => { guards.delete(guard) } }
export function canLeave(): boolean {
  const states = [...guards].map(guard => guard())
  if (states.includes('busy')) { window.alert('Attendi il termine del salvataggio.'); return false }
  return !states.includes('dirty') || window.confirm('Ci sono modifiche non salvate. Vuoi uscire senza salvarle?')
}
