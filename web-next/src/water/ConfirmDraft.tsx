import { useEffect, useRef, useState } from 'react'
import { ApiError, createApi } from '../lib/api'
import { registerLeaveGuard } from '../lib/leaveGuard'
import type { PublicConfig } from '../lib/config'
import type { ReviewRow } from './EditDraftRow'
import { isReviewable } from './reviewValidation'
// @ts-expect-error The legacy dashboard provides the shared review rules.
import { publishSummary, confirmError } from '../../../web/review-domain.js'

type Props = { rows: ReviewRow[]; checked: Set<string>; canEdit: boolean; blocked: boolean; draftId: string; config: PublicConfig; token: string; onPublished: (summary: string) => void; onExpired: () => void; onConflict: () => void; onConfirming: (confirming: boolean) => void }
export function ConfirmDraft({ rows, checked, canEdit, blocked, draftId, config, token, onPublished, onExpired, onConflict, onConfirming }: Props) {
  const [summary, setSummary] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  useEffect(() => {
    const unregister = registerLeaveGuard(() => inFlight.current ? 'busy' : null)
    const warn = (event: BeforeUnloadEvent) => { if (inFlight.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => { unregister(); window.removeEventListener('beforeunload', warn) }
  }, [])
  const ready = canEdit && !blocked && rows.length > 0 && rows.every(row => checked.has(row.id) && isReviewable(row))
  const description = publishSummary(rows) as string
  async function publish() {
    if (!ready || !summary || inFlight.current) return
    inFlight.current = true; setBusy(true); setError('')
    const snapshot = rows.map(({ id, unit_id, kind, period_start, period_end, amount }) => ({ id, unit_id, kind, period_start, period_end, amount }))
    try {
      await createApi(config, () => token).request<number>('/rest/v1/rpc/confirm_water_import_reviewed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_id: draftId, p_rows: snapshot }) })
      onPublished(description)
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else if (reason instanceof ApiError && reason.code === '40001') { setSummary(false); onConfirming(false); onConflict() }
      else setError(reason instanceof ApiError && reason.code ? confirmError(reason) as string : 'Impossibile verificare la pubblicazione. Ricarica la bozza prima di riprovare.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <section aria-label="Conferma importazione"><p>{rows.filter(row => checked.has(row.id)).length} di {rows.length} {rows.length === 1 ? 'riga controllata' : 'righe controllate'}</p>{!canEdit && <p>Per confermare serve anche il permesso di modifica dei consumi.</p>}
    {!summary ? <button className="button primary" disabled={!ready} onClick={() => { setSummary(true); onConfirming(true) }}>Conferma importazione</button> : <><p>Stai per pubblicare {description}.</p><p>Saranno visibili a chi ha il permesso «Consulta» sui consumi del progetto.</p>{error && <p role="alert">{error}</p>}<button className="button primary" disabled={busy || !ready} onClick={() => void publish()}>{busy ? 'Pubblicazione…' : 'Pubblica i consumi'}</button> <button className="button secondary" disabled={busy} onClick={() => { setSummary(false); setError(''); onConfirming(false) }}>Annulla</button></>}
  </section>
}
