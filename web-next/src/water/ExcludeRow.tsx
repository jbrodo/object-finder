import { useEffect, useRef, useState } from 'react'
import { ApiError, createApi } from '../lib/api'
import { registerLeaveGuard } from '../lib/leaveGuard'
import type { PublicConfig } from '../lib/config'

type Props = { rowId: string; name: string; draftId: string; projectId: string; buildingId: string; config: PublicConfig; token: string; disabled?: boolean; delay?: number; onPending: (pending: boolean) => void; onExcluded: () => void; onReload: () => void; onExpired: () => void }
export function ExcludeRow({ rowId, name, draftId, projectId, buildingId, config, token, disabled = false, delay = 8000, onPending, onExcluded, onReload, onExpired }: Props) {
  const [pending, setPending] = useState(false)
  const [saving, setSaving] = useState(false)
  const active = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const release = useRef<() => void>(() => {})
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); release.current() }, [])
  function undo() {
    if (timer.current === null) return
    clearTimeout(timer.current); timer.current = null; active.current = false; release.current(); setPending(false); onPending(false)
  }
  async function remove() {
    timer.current = null; setSaving(true)
    try {
      const filters = new URLSearchParams({ id: `eq.${rowId}`, import_id: `eq.${draftId}`, project_id: `eq.${projectId}`, building_id: `eq.${buildingId}`, select: 'id' })
      const result = await createApi(config, () => token).request<{ id: string }[]>(`/rest/v1/water_import_rows?${filters}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } })
      if (!Array.isArray(result) || result.length !== 1 || result[0].id !== rowId) throw new Error('Riga non verificabile')
      active.current = false; release.current(); onPending(false); onExcluded()
    } catch (reason) {
      active.current = false; release.current(); onPending(false)
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else onReload()
    } finally { setPending(false); setSaving(false) }
  }
  function exclude() {
    if (active.current || disabled) return
    active.current = true
    const unregister = registerLeaveGuard(() => active.current ? 'busy' : null)
    const warn = (event: BeforeUnloadEvent) => { if (active.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    release.current = () => { unregister(); window.removeEventListener('beforeunload', warn) }
    setPending(true); onPending(true)
    timer.current = setTimeout(() => { void remove() }, delay)
  }
  return pending ? <span role="status">{saving ? 'Esclusione in corso…' : <>Riga da escludere. <button type="button" className="button secondary" onClick={undo}>Annulla esclusione</button></>}</span> : <button type="button" className="button secondary" disabled={disabled} onClick={exclude}>Escludi riga {name}</button>
}
