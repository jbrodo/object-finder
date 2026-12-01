import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, createApi } from '../lib/api'
import { canLeave, registerLeaveGuard } from '../lib/leaveGuard'
import type { PublicConfig } from '../lib/config'
import type { ReviewRow } from './EditDraftRow'
// @ts-expect-error Shared validation with the current dashboard.
import { validPeriod } from '../../../web/review-domain.js'

type Group = { label: string | null; rows: ReviewRow[]; start: string; end: string }
type Props = { rows: ReviewRow[]; config: PublicConfig; token: string; projectId: string; buildingId: string; draftId: string; onSaved: (rows: ReviewRow[]) => void; onReload: () => void; onCancel: () => void; onExpired: () => void }
function groupsOf(rows: ReviewRow[]): Group[] {
  const groups = new Map<string | null, ReviewRow[]>()
  for (const row of rows) { const label = row.source_period_label; const group = groups.get(label) ?? []; group.push(row); groups.set(label, group) }
  return [...groups].map(([label, items]) => {
    const ranges = new Set(items.filter(row => row.period_start && row.period_end).map(row => `${row.period_start}/${row.period_end}`))
    const [start, end] = ranges.size === 1 ? [...ranges][0].split('/') : ['', '']
    return { label, rows: items, start, end }
  })
}
export function AssignPeriods({ rows, config, token, projectId, buildingId, draftId, onSaved, onReload, onCancel, onExpired }: Props) {
  const groups = groupsOf(rows)
  const [index, setIndex] = useState(0)
  const group = groups[index]
  const [start, setStart] = useState(group?.start ?? '')
  const [end, setEnd] = useState(group?.end ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const guard = useRef<'dirty' | 'busy' | null>(null)
  const inFlight = useRef(false)
  useLayoutEffect(() => { guard.current = busy ? 'busy' : start !== group?.start || end !== group?.end ? 'dirty' : null }, [busy, start, end, group?.start, group?.end])
  useEffect(() => {
    const unregister = registerLeaveGuard(() => guard.current)
    const warn = (event: BeforeUnloadEvent) => { if (guard.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => { unregister(); window.removeEventListener('beforeunload', warn) }
  }, [])
  function choose(next: number) {
    if (next === index || !canLeave()) return
    setIndex(next); setStart(groups[next].start); setEnd(groups[next].end); setError('')
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!group || inFlight.current) return
    const problem = validPeriod(start, end) as string | null
    if (problem) { setError(problem); return }
    const replaced = group.rows.filter(row => row.period_start && row.period_end && (row.period_start !== start || row.period_end !== end)).length
    if (replaced && !window.confirm(`${replaced} ${replaced === 1 ? 'riga ha' : 'righe hanno'} già date diverse. Sostituirle?`)) return
    inFlight.current = true; guard.current = 'busy'; setBusy(true); setError('')
    try {
      const filters = new URLSearchParams({ project_id: `eq.${projectId}`, building_id: `eq.${buildingId}`, import_id: `eq.${draftId}`, source_period_label: group.label === null ? 'is.null' : `eq.${group.label}`, select: 'id,period_start,period_end' })
      const updated = await createApi(config, () => token).request<{ id: string; period_start: string; period_end: string }[]>(`/rest/v1/water_import_rows?${filters}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ period_start: start, period_end: end }) })
      const expected = new Set(group.rows.map(row => row.id))
      if (!Array.isArray(updated) || updated.length !== expected.size || updated.some(row => row.period_start !== start || row.period_end !== end || !expected.delete(row.id)) || expected.size) throw new Error('La bozza è cambiata')
      const ids = new Set(updated.map(row => row.id))
      guard.current = null
      onSaved(rows.map(row => ids.has(row.id) ? { ...row, period_start: start, period_end: end } : row))
    } catch (reason) {
      guard.current = null
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else onReload()
    } finally { inFlight.current = false; setBusy(false) }
  }
  if (!group) return null
  return <form onSubmit={event => void submit(event)} aria-label="Assegna periodi"><h3>Assegna un periodo</h3><p>Le sigle del documento non indicano date precise. Inserisci le date per tutte le righe con la stessa sigla.</p>
    <label>Sigla del documento<select value={index} disabled={busy} onChange={event => choose(Number(event.target.value))}>{groups.map((item, i) => <option value={i} key={i}>{item.label ? `«${item.label}»` : item.label === null ? 'Senza sigla (nulla)' : 'Senza sigla'} · {item.rows.length} {item.rows.length === 1 ? 'riga' : 'righe'}</option>)}</select></label>
    <div className="object-filters"><label>Dal<input type="date" value={start} disabled={busy} onChange={event => { setStart(event.target.value); setError('') }} /></label><label>Al<input type="date" value={end} disabled={busy} onChange={event => { setEnd(event.target.value); setError('') }} /></label></div>
    {error && <p role="alert">{error}</p>}<button type="submit" className="button primary" disabled={busy}>{busy ? 'Salvataggio…' : `Applica a ${group.rows.length} ${group.rows.length === 1 ? 'riga' : 'righe'}`}</button> <button type="button" className="button secondary" disabled={busy} onClick={() => { if (canLeave()) onCancel() }}>Annulla</button>
  </form>
}
