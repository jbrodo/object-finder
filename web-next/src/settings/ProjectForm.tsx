import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, createApi } from '../lib/api'
import { canLeave, registerLeaveGuard } from '../lib/leaveGuard'
import type { PublicConfig } from '../lib/config'
type Project = { id: string; name: string; description?: string }
type Props = { config: PublicConfig; token: string; userId: string; project?: Project; onSaved: (project: Project) => void; onCancel: () => void; onExpired: () => void }
export function ProjectForm({ config, token, userId, project, onSaved, onCancel, onExpired }: Props) {
  const [name, setName] = useState(project?.name ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const id = useRef(project?.id ?? crypto.randomUUID())
  const inFlight = useRef(false)
  const guard = useRef<'dirty' | 'busy' | null>(null)
  useLayoutEffect(() => { guard.current = busy ? 'busy' : name !== (project?.name ?? '') || description !== (project?.description ?? '') ? 'dirty' : null }, [busy, name, description, project])
  useEffect(() => {
    const unregister = registerLeaveGuard(() => guard.current)
    const warn = (event: BeforeUnloadEvent) => { if (guard.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => { unregister(); window.removeEventListener('beforeunload', warn) }
  }, [])
  async function save(event: FormEvent) {
    event.preventDefault(); if (inFlight.current || !name.trim()) return
    inFlight.current = true; setBusy(true); setError('')
    const api = createApi(config, () => token)
    const value = { name: name.trim(), description: description.trim() }
    try {
      if (project) {
        const result = await api.request<Project[]>(`/rest/v1/projects?${new URLSearchParams({ id: `eq.${id.current}` })}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(value) })
        if (!Array.isArray(result) || result.length !== 1 || result[0].id !== id.current) throw new Error('Progetto non aggiornato')
        guard.current = null; onSaved(result[0])
      } else {
        try { await api.request('/rest/v1/projects', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ ...value, id: id.current, owner_id: userId }) }) }
        catch (reason) {
          if (reason instanceof ApiError && reason.status === 401) throw reason
          const existing = await api.allRows<Project>('projects', { id: `eq.${id.current}`, select: 'id,name,description' })
          if (existing.length !== 1 || existing[0].id !== id.current) throw reason
          guard.current = null; onSaved(existing[0]); return
        }
        guard.current = null; onSaved({ id: id.current, ...value })
      }
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else setError('Impossibile salvare il progetto. Controlla la connessione e i permessi, poi riprova.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <form onSubmit={event => void save(event)} aria-label={project ? 'Modifica progetto' : 'Nuovo progetto'}><h2>{project ? 'Modifica progetto' : 'Nuovo progetto'}</h2><label>Nome<input required maxLength={120} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label><label>Descrizione<textarea maxLength={1000} value={description} disabled={busy} onChange={event => setDescription(event.target.value)} /></label>{error && <p role="alert">{error}</p>}<button className="button primary" disabled={busy} type="submit">{busy ? 'Salvataggio…' : project ? 'Salva progetto' : 'Crea progetto'}</button> <button className="button secondary" type="button" disabled={busy} onClick={() => { if (canLeave()) onCancel() }}>Annulla</button></form>
}
