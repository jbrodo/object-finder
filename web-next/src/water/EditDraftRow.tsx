import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, createApi } from '../lib/api'
import { canLeave, registerLeaveGuard } from '../lib/leaveGuard'
import type { PublicConfig } from '../lib/config'
// @ts-expect-error The current dashboard owns this validation until migration is complete.
import { reviewRow } from '../../../web/review-domain.js'
// @ts-expect-error The current dashboard owns these labels until migration is complete.
import { WARNING_LABELS } from '../../../web/xlsx-import.js'

export type ReviewRow = { id: string; source_row: string | null; source_unit_label: string | null; source_period_label: string | null; source_amount: string | null; source_warnings: string[] | null; unit_id: string | null; kind: string | null; period_start: string | null; period_end: string | null; amount: string | number | null }
export type Unit = { id: string; label: string; section: string | null }
type Values = { unit_id: string; kind: string; period_start: string; period_end: string; amount: string }
type Props = { row: ReviewRow; units: Unit[]; config: PublicConfig; token: string; projectId: string; buildingId: string; draftId: string; onSaved: (row: ReviewRow) => void; onCancel: () => void; onExpired: () => void }
function values(row: ReviewRow): Values { return { unit_id: row.unit_id ?? '', kind: row.kind ?? '', period_start: row.period_start ?? '', period_end: row.period_end ?? '', amount: row.amount == null ? '' : String(row.amount).replace('.', ',') } }

export function EditDraftRow({ row, units, config, token, projectId, buildingId, draftId, onSaved, onCancel, onExpired }: Props) {
  const [form, setForm] = useState(() => values(row))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const state = useRef<'dirty' | 'busy' | null>(null)
  const [initial] = useState(() => values(row))
  const inFlight = useRef(false)
  useLayoutEffect(() => { state.current = busy ? 'busy' : JSON.stringify(form) === JSON.stringify(initial) ? null : 'dirty' }, [busy, form, initial])
  useEffect(() => {
    const unregister = registerLeaveGuard(() => state.current)
    const warn = (event: BeforeUnloadEvent) => { if (state.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => { unregister(); window.removeEventListener('beforeunload', warn) }
  }, [])
  function update(key: keyof Values, value: string) { setForm(current => ({ ...current, [key]: value })); setError('') }
  async function save(event: FormEvent) {
    event.preventDefault(); if (inFlight.current) return
    const result = reviewRow(form) as { error?: string; value?: Values }
    if (result.error || !result.value) { setError(result.error ?? 'Controlla i dati.'); return }
    inFlight.current = true; setBusy(true); setError('')
    try {
      const filters = new URLSearchParams({ id: `eq.${row.id}`, import_id: `eq.${draftId}`, project_id: `eq.${projectId}`, building_id: `eq.${buildingId}` })
      const updated = await createApi(config, () => token).request<unknown[]>(`/rest/v1/water_import_rows?${filters}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(result.value) })
      if (!Array.isArray(updated) || updated.length !== 1) throw new Error('Riga non aggiornata')
      state.current = null; onSaved({ ...row, ...result.value })
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else setError('Impossibile salvare la riga. Controlla i dati e riprova.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <form onSubmit={event => void save(event)} aria-label={`Modifica ${row.source_row || 'riga'}`}><h4>{row.source_row || 'Riga importata'}</h4><p>Nel documento: appartamento {row.source_unit_label || 'non rilevato'} · periodo {row.source_period_label || 'non rilevato'} · valore {row.source_amount ?? 'non rilevato'}</p>
    {!!row.source_warnings?.length && <p>Avvisi: {row.source_warnings.map(code => (WARNING_LABELS as Record<string, string>)[code] ?? code).join('; ')}</p>}
    <div className="object-filters"><label>Appartamento<select value={form.unit_id} disabled={busy} onChange={event => update('unit_id', event.target.value)}><option value="">Seleziona</option>{units.map(unit => <option key={unit.id} value={unit.id}>{[unit.section, unit.label].filter(Boolean).join(' · ')}</option>)}</select></label>
    <label>Tipo di acqua<select value={form.kind} disabled={busy} onChange={event => update('kind', event.target.value)}><option value="">Seleziona</option><option value="cold">Fredda</option><option value="hot">Calda</option></select></label>
    <label>Dal<input type="date" value={form.period_start} disabled={busy} onChange={event => update('period_start', event.target.value)} /></label><label>Al<input type="date" value={form.period_end} disabled={busy} onChange={event => update('period_end', event.target.value)} /></label><label>Consumo (m³)<input type="text" inputMode="decimal" value={form.amount} disabled={busy} onChange={event => update('amount', event.target.value)} /></label></div>
    {error && <p role="alert">{error}</p>}<button className="button primary" disabled={busy} type="submit">{busy ? 'Salvataggio…' : 'Salva riga'}</button> <button className="button secondary" type="button" disabled={busy} onClick={() => { if (canLeave()) onCancel() }}>Annulla</button>
  </form>
}
