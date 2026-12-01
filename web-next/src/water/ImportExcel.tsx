import { useRef, useState } from 'react'
import { ApiError, createApi } from '../lib/api'
import type { PublicConfig } from '../lib/config'
// The legacy parser and staging helpers are shared until the migration is complete.
// @ts-expect-error Legacy JavaScript module has no type declarations.
import { extractWaterCandidates, MAX_ARCHIVE, oversizedFields, sheetOf, XlsxError } from '../../../web/xlsx.js'
// @ts-expect-error Legacy JavaScript module has no type declarations.
import { asXlsxFile, buildStagePayload, MAX_DRAFT_ROWS, sheetSummary, stageDraft, warningSummary, XLSX_MIME } from '../../../web/xlsx-import.js'

type Row = { source_row: string; unit_label: string; period_label: string; raw_amount: string; warnings: string[] }
type Result = { rows: Row[]; warnings: { sheet: string; reason: string }[] }
type Parsed = { file: File; result: Result; id: string }
type Props = { config: PublicConfig; token: string; projectId: string; buildingId: string; onCreated: (message: string) => void; onExpired: () => void }

export function ImportExcel({ config, token, projectId, buildingId, onCreated, onExpired }: Props) {
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [acknowledged, setAcknowledged] = useState(false)
  const [attach, setAttach] = useState(true)
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const reading = useRef(0)
  const inFlight = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  async function choose(file?: File) {
    const current = ++reading.current
    setParsed(null); setSelected([]); setAcknowledged(false); setAttempted(false); setMessage('')
    if (!file) return
    if (file.size > MAX_ARCHIVE) { setMessage('Il file supera 6 MB.'); return }
    setMessage('Lettura del file…')
    try {
      const result = await extractWaterCandidates(new Uint8Array(await file.arrayBuffer())) as Result
      if (current !== reading.current) return
      setParsed({ file: asXlsxFile(file) as File, result, id: crypto.randomUUID() })
      setSelected((sheetSummary(result) as { name: string }[]).map(sheet => sheet.name)); setMessage('')
    } catch (error) {
      if (current === reading.current) setMessage(error instanceof XlsxError && error instanceof Error ? `Impossibile leggere il file: ${error.message}.` : 'Impossibile leggere il file. Controlla che sia un .xlsx.')
    }
  }
  const sheets = parsed ? sheetSummary(parsed.result) as { name: string; rows: number }[] : []
  const rows = parsed?.result.rows.filter(row => selected.includes(sheetOf(row) as string)) ?? []
  const tooLong = oversizedFields(rows) as string[]
  const problem = rows.length > MAX_DRAFT_ROWS ? `Una bozza può contenere al massimo ${MAX_DRAFT_ROWS} righe: deseleziona alcuni fogli.` : tooLong.length ? `Testo troppo lungo (oltre 200 caratteri) in ${tooLong.slice(0, 3).join(', ')}.` : ''
  async function submit() {
    if (!parsed || !rows.length || problem || (parsed.result.warnings.length > 0 && !acknowledged) || inFlight.current) return
    inFlight.current = true; setAttempted(true); setBusy(true); setMessage('Creazione della bozza…')
    const api = createApi(config, () => token)
    try {
      const payload = buildStagePayload({ rows, projectId, buildingId, importId: parsed.id, fileName: parsed.file.name })
      await stageDraft(api.request, payload)
      let note = ''
      if (attach) {
        try {
          const file = parsed.file
          if (file.type !== XLSX_MIME || file.size < 1 || file.size > MAX_ARCHIVE) throw new Error('File non valido')
          const id = crypto.randomUUID(); const path = `${projectId}/${parsed.id}/${id}`
          const saved = await api.request<unknown[]>('/rest/v1/water_import_documents', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ id, project_id: projectId, building_id: buildingId, import_id: parsed.id, storage_path: path, filename: file.name, media_type: file.type }) })
          if (!Array.isArray(saved) || saved.length !== 1) throw new Error('Documento non registrato')
          const response = await fetch(`${config.url}/storage/v1/object/water-documents/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { apikey: config.key, Authorization: `Bearer ${token}`, 'Content-Type': file.type, 'x-upsert': 'false' }, body: file, redirect: 'error' })
          if (!response.ok) throw new Error('Documento non caricato')
        } catch { note = ' Il file originale non è stato allegato: puoi allegarlo dalla dashboard attuale.' }
      }
      setParsed(null); setSelected([]); setAttempted(false); setMessage('')
      if (fileInput.current) fileInput.current.value = ''
      onCreated(`Bozza creata con ${rows.length} ${rows.length === 1 ? 'riga' : 'righe'}. Completa la revisione nella dashboard attuale.${note}`)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onExpired()
      else setMessage('Impossibile creare la bozza. Controlla la connessione e i permessi, poi riprova: la bozza non verrà duplicata.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <details><summary>Importa da Excel</summary><p>Il file viene letto in questa pagina e diventa una bozza da rivedere. Nessun consumo viene registrato finché non confermi nella dashboard attuale.</p><p>Ogni foglio deve contenere APPARTAMENTO e almeno una colonna AFS o ACS STAGIONE oppure LETTURA (MC).</p>
    <label>File Excel (.xlsx, massimo 6 MB) <input ref={fileInput} type="file" accept={`.xlsx,${XLSX_MIME}`} disabled={busy || attempted} onChange={event => void choose(event.target.files?.[0])} /></label>
    {parsed && <>
      {!sheets.length ? <p>Nessuna riga riconosciuta. Controlla le intestazioni del file.</p> : <fieldset disabled={busy || attempted}><legend>Fogli da importare</legend>{sheets.map(sheet => <label key={sheet.name}><input type="checkbox" checked={selected.includes(sheet.name)} onChange={event => setSelected(current => event.target.checked ? [...current, sheet.name] : current.filter(name => name !== sheet.name))} /> {sheet.name} · {sheet.rows} {sheet.rows === 1 ? 'riga' : 'righe'}</label>)}</fieldset>}
      {!!parsed.result.warnings.length && <><p>Questi fogli non verranno importati:</p><ul>{parsed.result.warnings.map((warning, index) => <li key={index}>{warning.sheet || 'Senza nome'}: {warning.reason}</li>)}</ul><label><input type="checkbox" checked={acknowledged} disabled={busy || attempted} onChange={event => setAcknowledged(event.target.checked)} /> Ho controllato che i fogli esclusi non contengano consumi da importare</label></>}
      {!!sheets.length && <><p>{rows.length} {rows.length === 1 ? 'riga selezionata' : 'righe selezionate'}</p><ul>{(warningSummary(rows) as { code: string; count: number; label: string }[]).map(item => <li key={item.code}>{item.count} con {item.label}</li>)}</ul><label><input type="checkbox" checked={attach} disabled={busy || attempted} onChange={event => setAttach(event.target.checked)} /> Allega il file originale alla bozza (può contenere metadati, ad esempio l’autore)</label>{problem && <p role="alert">{problem}</p>}<p><button className="button primary" disabled={busy || !rows.length || !!problem || (!!parsed.result.warnings.length && !acknowledged)} onClick={() => void submit()}>Crea bozza</button></p></>}
    </>}{message && <p role="status">{message}</p>}
  </details>
}
