import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, createApi } from '../lib/api'
import { canLeave, registerLeaveGuard } from '../lib/leaveGuard'
import type { PublicConfig } from '../lib/config'
import type { ReviewRow, Unit } from './EditDraftRow'
// @ts-expect-error Shared matching rules with the current dashboard.
import { unitGroups, NEW_UNIT } from '../../../web/review-domain.js'

type Group = { label: string | null; rows: ReviewRow[]; proposal: string; reason: string; creatable: boolean }
type Props = { rows: ReviewRow[]; units: Unit[]; config: PublicConfig; token: string; projectId: string; buildingId: string; draftId: string; canCreate: boolean; onSaved: (rows: ReviewRow[], unit?: Unit) => void; onReload: () => void; onCancel: () => void; onExpired: () => void }
const reasons: Record<string, string> = { linked: 'già collegato', match: 'stessa etichetta', new: 'non esiste ancora', mixed: 'righe collegate ad appartamenti diversi', placeholder: 'possibile totale o segnaposto: verifica', ambiguous: 'più appartamenti con questa etichetta: scegli', none: 'nessuna corrispondenza: scegli' }
function makeGroups(rows: ReviewRow[], units: Unit[], canCreate: boolean): Group[] {
  const groups = new Map<string | null, ReviewRow[]>()
  for (const row of rows) { const label = row.source_unit_label; const group = groups.get(label) ?? []; group.push(row); groups.set(label, group) }
  return [...groups].map(([label, items]) => ({ ...(unitGroups(items, units, { canCreate }) as Group[])[0], label }))
}
export function AssignUnits({ rows, units, config, token, projectId, buildingId, draftId, canCreate, onSaved, onReload, onCancel, onExpired }: Props) {
  const groups = makeGroups(rows, units, canCreate)
  const [index, setIndex] = useState(0)
  const group = groups[index]
  const [choice, setChoice] = useState(group?.proposal ?? '')
  const [busy, setBusy] = useState(false)
  const guard = useRef<'dirty' | 'busy' | null>(null)
  const inFlight = useRef(false)
  useLayoutEffect(() => { guard.current = busy ? 'busy' : choice !== group?.proposal ? 'dirty' : null }, [busy, choice, group?.proposal])
  useEffect(() => {
    const unregister = registerLeaveGuard(() => guard.current)
    const warn = (event: BeforeUnloadEvent) => { if (guard.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => { unregister(); window.removeEventListener('beforeunload', warn) }
  }, [])
  function choose(next: number) {
    if (next === index || !canLeave()) return
    setIndex(next); setChoice(groups[next].proposal)
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!group || !choice || inFlight.current || (choice === NEW_UNIT && !group.creatable)) return
    const replaced = group.rows.filter(row => row.unit_id && row.unit_id !== choice).length
    if (replaced && !window.confirm(`${replaced} ${replaced === 1 ? 'riga è già collegata' : 'righe sono già collegate'} a un altro appartamento. Sostituire?`)) return
    inFlight.current = true; guard.current = 'busy'; setBusy(true)
    const api = createApi(config, () => token)
    try {
      let id = choice; let created: Unit | undefined
      if (choice === NEW_UNIT) {
        const label = (group.label ?? '').trim().replace(/\s+/g, ' ')
        const saved = await api.request<Unit[]>('/rest/v1/water_units', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify([{ project_id: projectId, building_id: buildingId, label, section: '' }]) })
        if (!Array.isArray(saved) || saved.length !== 1 || !saved[0]?.id || saved[0].label !== label) throw new Error('Appartamento non verificabile')
        created = saved[0]; id = created.id
      }
      const filters = new URLSearchParams({ project_id: `eq.${projectId}`, building_id: `eq.${buildingId}`, import_id: `eq.${draftId}`, source_unit_label: group.label === null ? 'is.null' : `eq.${group.label}`, select: 'id,unit_id' })
      const saved = await api.request<{ id: string; unit_id: string }[]>(`/rest/v1/water_import_rows?${filters}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ unit_id: id }) })
      const expected = new Set(group.rows.map(row => row.id))
      if (!Array.isArray(saved) || saved.length !== expected.size || saved.some(row => row.unit_id !== id || !expected.delete(row.id)) || expected.size) throw new Error('La bozza è cambiata')
      const ids = new Set(saved.map(row => row.id)); guard.current = null
      onSaved(rows.map(row => ids.has(row.id) ? { ...row, unit_id: id } : row), created)
    } catch (reason) {
      guard.current = null
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else onReload()
    } finally { inFlight.current = false; setBusy(false) }
  }
  if (!group) return null
  const total = group.rows.length
  return <form onSubmit={event => void submit(event)} aria-label="Collega appartamenti"><h3>Collega gli appartamenti</h3><p>Controlla le corrispondenze con il documento prima di applicarle. {canCreate ? 'Puoi creare un appartamento mancante.' : 'Per creare appartamenti nuovi serve il permesso di modifica dei consumi.'}</p>
    <label>Etichetta nel documento<select value={index} disabled={busy} onChange={event => choose(Number(event.target.value))}>{groups.map((item, i) => <option value={i} key={i}>{item.label ? `«${item.label}»` : item.label === null ? 'Senza etichetta (nulla)' : 'Senza etichetta'} · {item.rows.length} {item.rows.length === 1 ? 'riga' : 'righe'}</option>)}</select></label>
    <p>{reasons[group.reason] ?? group.reason}</p><label>Appartamento<select value={choice} disabled={busy} onChange={event => setChoice(event.target.value)}><option value="">Non collegare ora</option>{units.map(unit => <option key={unit.id} value={unit.id}>{[unit.section, unit.label].filter(Boolean).join(' · ')}</option>)}{group.creatable && <option value={NEW_UNIT}>Nuovo appartamento «{group.label?.trim().replace(/\s+/g, ' ')}»</option>}</select></label>
    <p><button type="submit" className="button primary" disabled={busy || !choice || group.rows.every(row => row.unit_id === choice)}>{busy ? 'Salvataggio…' : `Collega ${total} ${total === 1 ? 'riga' : 'righe'}`}</button> <button type="button" className="button secondary" disabled={busy} onClick={() => { if (canLeave()) onCancel() }}>Annulla</button></p>
  </form>
}
