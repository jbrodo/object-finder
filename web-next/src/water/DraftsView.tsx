import { useEffect, useRef, useState } from 'react'
import { ApiError, createApi } from '../lib/api'
import type { PublicConfig } from '../lib/config'
import { ImportExcel } from './ImportExcel'
import { EditDraftRow, type ReviewRow, type Unit } from './EditDraftRow'
import { canLeave } from '../lib/leaveGuard'
import { AssignPeriods } from './AssignPeriods'
import { AssignUnits } from './AssignUnits'
import { ExcludeRow } from './ExcludeRow'
import { ConfirmDraft } from './ConfirmDraft'
import { isReviewable } from './reviewValidation'
// @ts-expect-error Labels shared with the existing dashboard.
import { WARNING_LABELS } from '../../../web/xlsx-import.js'

type Draft = { id: string; source_name: string; source_type: string; created_by: string; created_at: string; confirmed_at: string | null }
type DraftRow = ReviewRow
type Document = { id: string; storage_path: string; filename: string; media_type: string }
type Props = { config: PublicConfig; token: string; projectId: string; buildingId: string; buildingName: string; userId: string; units?: Unit[]; canEdit?: boolean; onBack: () => void; onExpired: () => void }
const formatDay = (value: string | null) => value && /^\d{4}-\d{2}-\d{2}/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : '—'

export function DraftsView({ config, token, projectId, buildingId, buildingName, userId, units = [], canEdit = false, onBack, onExpired }: Props) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [selected, setSelected] = useState<Draft | null>(null)
  const [rows, setRows] = useState<DraftRow[] | null>(null)
  const [documents, setDocuments] = useState<Document[] | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [download, setDownload] = useState<{ url: string; name: string } | null>(null)
  const [documentStatus, setDocumentStatus] = useState('')
  const [createdMessage, setCreatedMessage] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [assigningPeriods, setAssigningPeriods] = useState(false)
  const [assigningUnits, setAssigningUnits] = useState(false)
  const [excluding, setExcluding] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [published, setPublished] = useState('')
  const [draftUnits, setDraftUnits] = useState<Unit[]>(units)
  const [detailRetry, setDetailRetry] = useState(0)
  const [detailStatus, setDetailStatus] = useState('')
  const documentUrl = useRef('')
  const requestId = useRef(0)
  useEffect(() => () => { requestId.current++; if (documentUrl.current) URL.revokeObjectURL(documentUrl.current) }, [])
  useEffect(() => {
    let active = true
    const api = createApi(config, () => token)
    const scope = { project_id: `eq.${projectId}`, building_id: `eq.${buildingId}` }
    api.allRows<Draft>('water_imports', { ...scope, select: 'id,source_name,source_type,created_by,created_at,confirmed_at', order: 'created_at.desc,id.asc' }).then(async items => {
      const pending = items.filter(item => !item.confirmed_at)
      const ids = pending.map(item => item.id).filter(id => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
      const nextCounts: Record<string, number> = {}
      try {
        const found = ids.length ? await api.allRows<{ import_id: string }>('water_import_rows', { ...scope, import_id: `in.(${ids.join(',')})`, select: 'import_id' }) : []
        for (const row of found) nextCounts[row.import_id] = (nextCounts[row.import_id] ?? 0) + 1
      } catch (reason) { if (reason instanceof ApiError && reason.status === 401) throw reason }
      if (active) { setDrafts(pending); setCounts(nextCounts); setError('') }
    }).catch(reason => {
      if (!active) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else setError('Impossibile caricare le importazioni. Controlla la connessione e riprova.')
    })
    return () => { active = false }
  }, [config, token, projectId, buildingId, onExpired, retry])
  useEffect(() => {
    if (!selected) return
    let active = true
    const api = createApi(config, () => token)
    const filters = { project_id: `eq.${projectId}`, building_id: `eq.${buildingId}`, import_id: `eq.${selected.id}` }
    Promise.all([
      api.allRows<DraftRow>('water_import_rows', { ...filters, select: 'id,source_row,source_unit_label,source_period_label,source_amount,source_warnings,unit_id,kind,period_start,period_end,amount', order: 'source_row.asc,id.asc' }),
      api.allRows<Document>('water_import_documents', { ...filters, select: 'id,storage_path,filename,media_type,created_by', order: 'created_at.asc,id.asc' }),
      api.allRows<Unit>('water_units', { project_id: `eq.${projectId}`, building_id: `eq.${buildingId}`, select: 'id,label,section', order: 'id.asc' }),
    ]).then(([nextRows, nextDocuments, nextUnits]) => { if (active) { setRows(nextRows); setDocuments(nextDocuments); setDraftUnits(nextUnits); setChecked(new Set()); setError('') } }).catch(reason => {
      if (!active) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else setError('Impossibile caricare la bozza. Torna all’elenco e riprova.')
    })
    return () => { active = false }
  }, [config, token, projectId, buildingId, selected, onExpired, detailRetry])
  async function prepareDocument(doc: Document) {
    const current = ++requestId.current
    if (documentUrl.current) URL.revokeObjectURL(documentUrl.current)
    documentUrl.current = ''; setDownload(null)
    setDocumentStatus('Caricamento del documento…')
    try {
      const path = doc.storage_path.split('/').map(encodeURIComponent).join('/')
      const response = await fetch(`${config.url}/storage/v1/object/authenticated/water-documents/${path}`, { headers: { apikey: config.key, Authorization: `Bearer ${token}` }, redirect: 'error' })
      if (response.status === 401) throw new ApiError('Sessione scaduta', 401)
      if (!response.ok) throw new Error('Documento non disponibile')
      const blob = await response.blob()
      if (current !== requestId.current) return
      if (documentUrl.current) URL.revokeObjectURL(documentUrl.current)
      documentUrl.current = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }))
      setDownload({ url: documentUrl.current, name: doc.filename }); setDocumentStatus('Documento pronto da scaricare.')
    } catch (reason) {
      if (current !== requestId.current) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else setDocumentStatus('Documento non disponibile. Controlla la connessione e riprova.')
    }
  }
  function backToList() {
    if (!canLeave()) return
    requestId.current++; if (documentUrl.current) URL.revokeObjectURL(documentUrl.current)
    documentUrl.current = ''; setDownload(null); setDocumentStatus(''); setSelected(null); setEditing(null); setAssigningPeriods(false); setAssigningUnits(false); setChecked(new Set()); setConfirming(false); setDetailStatus(''); setRows(null); setDocuments(null); setError('')
  }
  if (published) return <section><h2>Consumi pubblicati</h2><p>Hai pubblicato {published}. Li vede chi ha il permesso «Consulta».</p><button className="button primary" onClick={onBack}>Vai ai consumi d’acqua</button></section>
  if (selected) return <section aria-labelledby="draft-title"><button className="button secondary" onClick={backToList}>Torna alle importazioni</button><h2 id="draft-title">{selected.source_name}</h2><p>{selected.created_by === userId ? 'Confronta ogni riga con il documento originale e segnala quelle controllate.' : 'Bozza di un altro membro · sola lettura.'}</p>
    {error ? <p role="alert">{error}</p> : !rows || !documents ? <p role="status">Caricamento della bozza…</p> : <>
      <section><h3>Documenti originali</h3>{documents.length ? <ul>{documents.map(doc => <li key={doc.id}><button className="sort-button" onClick={() => void prepareDocument(doc)}>{doc.filename}</button></li>)}</ul> : <p>Nessun documento allegato.</p>}{documentStatus && <p role="status">{documentStatus}</p>}{download && <a className="button secondary" href={download.url} download={download.name}>Scarica {download.name}</a>}</section>
      {detailStatus && <p role="status">{detailStatus}</p>}
      {selected.created_by === userId && !!rows.length && (assigningPeriods ? <AssignPeriods rows={rows} config={config} token={token} projectId={projectId} buildingId={buildingId} draftId={selected.id} onExpired={onExpired} onCancel={() => setAssigningPeriods(false)} onSaved={updated => { setRows(updated); setChecked(new Set()); setAssigningPeriods(false); setDetailStatus('Periodo assegnato. Controlla le righe interessate.') }} onReload={() => { setAssigningPeriods(false); setRows(null); setDocuments(null); setDetailStatus('Impossibile verificare tutte le modifiche: la bozza è stata ricaricata. Controlla i periodi.'); setDetailRetry(value => value + 1) }} /> : <button className="button secondary" disabled={!!editing || assigningUnits || excluding || confirming} onClick={() => { setDetailStatus(''); setAssigningPeriods(true) }}>Assegna periodi</button>)}
      {selected.created_by === userId && !!rows.length && (assigningUnits ? <AssignUnits rows={rows} units={draftUnits} config={config} token={token} projectId={projectId} buildingId={buildingId} draftId={selected.id} canCreate={canEdit} onExpired={onExpired} onCancel={() => setAssigningUnits(false)} onSaved={(updated, created) => { setRows(updated); setChecked(new Set()); if (created) setDraftUnits(current => [...current, created]); setAssigningUnits(false); setDetailStatus('Appartamento collegato. Controlla le righe interessate.') }} onReload={() => { setAssigningUnits(false); setRows(null); setDocuments(null); setDetailStatus('Impossibile verificare tutte le modifiche: la bozza e gli appartamenti sono stati ricaricati. Controlla e riprova.'); setDetailRetry(value => value + 1) }} /> : <button className="button secondary" disabled={!!editing || assigningPeriods || excluding || confirming} onClick={() => { setDetailStatus(''); setAssigningUnits(true) }}>Collega appartamenti</button>)}
      <section><h3>Righe estratte</h3>{!rows.length ? <p>Questa bozza non contiene righe.</p> : <><div className="table-scroll" role="region" aria-label="Righe della bozza" tabIndex={0}><table><thead><tr><th>Origine</th><th>Appartamento rilevato</th><th>Appartamento collegato</th><th>Periodo rilevato</th><th>Periodo assegnato</th><th>Valore rilevato</th><th>Acqua</th><th>Consumo</th><th>Avvisi</th>{selected.created_by === userId && <><th>Controllata</th><th>Azioni</th></>}</tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{row.source_row || '—'}</td><td>{row.source_unit_label || '—'}</td><td>{(() => { const unit = draftUnits.find(item => item.id === row.unit_id); return unit ? [unit.section, unit.label].filter(Boolean).join(' · ') : 'Da collegare' })()}</td><td>{row.source_period_label || '—'}</td><td>{row.period_start && row.period_end ? `${formatDay(row.period_start)} – ${formatDay(row.period_end)}` : 'Da assegnare'}</td><td>{row.source_amount ?? '—'}</td><td>{row.kind === 'cold' ? 'Fredda' : row.kind === 'hot' ? 'Calda' : 'Da scegliere'}</td><td>{row.amount ?? '—'}</td><td>{row.source_warnings?.length ? row.source_warnings.map(code => (WARNING_LABELS as Record<string, string>)[code] ?? code).join('; ') : '—'}</td>{selected.created_by === userId && <><td><label><input type="checkbox" aria-label={`Riga controllata ${row.source_row || row.id}`} disabled={!!editing || assigningPeriods || assigningUnits || excluding || confirming || !isReviewable(row)} checked={checked.has(row.id)} onChange={event => setChecked(current => { const next = new Set(current); if (event.target.checked) next.add(row.id); else next.delete(row.id); return next })} /> Controllata</label>{!isReviewable(row) && <small>Completa la riga prima di controllarla.</small>}</td><td><button className="button secondary" disabled={assigningPeriods || assigningUnits || excluding || confirming} onClick={() => { if (editing === row.id || canLeave()) setEditing(row.id) }}>Modifica {row.source_row || 'riga'}</button> <ExcludeRow rowId={row.id} name={row.source_row || 'importata'} draftId={selected.id} projectId={projectId} buildingId={buildingId} config={config} token={token} disabled={!!editing || assigningPeriods || assigningUnits || excluding || confirming} onPending={setExcluding} onExpired={onExpired} onExcluded={() => { setRows(current => current?.filter(item => item.id !== row.id) ?? null); setChecked(new Set()); setRetry(value => value + 1); setDetailStatus('Riga esclusa dalla bozza.') }} onReload={() => { setRows(null); setDocuments(null); setDetailStatus('Impossibile verificare l’esclusione: controlla la bozza ricaricata.'); setDetailRetry(value => value + 1) }} /></td></>}</tr>)}</tbody></table></div>{editing && rows.find(row => row.id === editing) && <EditDraftRow key={editing} row={rows.find(row => row.id === editing)!} units={draftUnits} config={config} token={token} projectId={projectId} buildingId={buildingId} draftId={selected.id} onExpired={onExpired} onCancel={() => setEditing(null)} onSaved={saved => { setRows(current => current?.map(row => row.id === saved.id ? saved : row) ?? null); setChecked(new Set()); setEditing(null) }} />}</>}</section>
      {selected.created_by === userId && <ConfirmDraft rows={rows} checked={checked} canEdit={canEdit} blocked={!!editing || assigningPeriods || assigningUnits || excluding} draftId={selected.id} config={config} token={token} onExpired={onExpired} onConfirming={setConfirming} onPublished={description => { setPublished(description); setConfirming(false) }} onConflict={() => { setChecked(new Set()); setRows(null); setDocuments(null); setDetailStatus('La bozza è cambiata in un’altra scheda. Controlla di nuovo le righe ricaricate.'); setDetailRetry(value => value + 1) }} />}
    </>}
  </section>
  return <section aria-labelledby="drafts-title"><button className="button secondary" onClick={onBack}>Torna ai consumi</button><h2 id="drafts-title">Importazioni da rivedere</h2><p>Bozze di {buildingName}. Controlla ogni riga prima della pubblicazione.</p>
    <ImportExcel config={config} token={token} projectId={projectId} buildingId={buildingId} onExpired={onExpired} onCreated={message => { setCreatedMessage(message); setRetry(value => value + 1) }} />
    {createdMessage && <p role="status">{createdMessage}</p>}
    {error ? <div role="alert"><p>{error}</p><button className="button secondary" onClick={() => { setError(''); setDrafts(null); setRetry(value => value + 1) }}>Riprova</button></div> : !drafts ? <p role="status">Caricamento delle importazioni…</p> : !drafts.length ? <p>Nessuna importazione da rivedere per questo condominio.</p> : <ul className="object-list">{drafts.map(draft => <li key={draft.id}><button className="object-row" onClick={() => { setSelected(draft); setRows(null); setDocuments(null) }}><strong>{draft.source_name}</strong><span>{draft.created_by === userId ? 'Da rivedere' : 'Creata da un altro membro · sola lettura'} · creata il {formatDay(draft.created_at)}{counts[draft.id] != null ? ` · ${counts[draft.id]} ${counts[draft.id] === 1 ? 'riga' : 'righe'}` : ''}</span></button></li>)}</ul>}
  </section>
}
