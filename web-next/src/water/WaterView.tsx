import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError, createApi } from '../lib/api'
import type { PublicConfig } from '../lib/config'
import { changeText, seasonSummary, sortRows, type SortKey, type SortDirection } from './domain'
import { parseSiteModel, unitsOfBlock } from '../site/model'
import { DraftsView } from './DraftsView'
const SiteView = lazy(() => import('../site/SiteView').then(module => ({ default: module.SiteView })))

type Building = { id: string; name: string; site_model?: unknown }
type Unit = { id: string; label: string; section: string | null }
type Consumption = { id: string; unit_id: string; kind: string; period_start: string; period_end: string; amount: number | string | null; import_row_id?: string | null; updated_at?: string | null }
type ImportRow = { id: string; import_id: string; source_row: string | null }
type Import = { id: string; source_name: string; confirmed_at: string | null }
type Props = { config: PublicConfig; token: string; projectId: string; userId?: string; canImport?: boolean; canEdit?: boolean; onExpired: () => void }
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : '—'
const amount = (value: number | string | null) => value === null || value === '' || !Number.isFinite(Number(value)) ? '—' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: 3 }).format(Number(value))

export function WaterView({ config, token, projectId, userId = '', canImport = false, canEdit = false, onExpired }: Props) {
  const [buildings, setBuildings] = useState<Building[]>([])
  const [building, setBuilding] = useState('')
  const [buildingLoading, setBuildingLoading] = useState(true)
  const [units, setUnits] = useState<Unit[]>([])
  const [rows, setRows] = useState<Consumption[]>([])
  const [sourceRows, setSourceRows] = useState<ImportRow[]>([])
  const [imports, setImports] = useState<Import[]>([])
  const [loading, setLoading] = useState(true)
  const [buildingError, setBuildingError] = useState('')
  const [dataError, setDataError] = useState('')
  const [unit, setUnit] = useState('')
  const [kind, setKind] = useState('')
  const [period, setPeriod] = useState('')
  const [retry, setRetry] = useState(0)
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: 'period', direction: 'desc' })
  const [blockId, setBlockId] = useState<string | null>(null)
  const [showDrafts, setShowDrafts] = useState(false)
  const selectBlock = useCallback((id: string | null) => { setBlockId(id); setUnit('') }, [])
  useEffect(() => {
    let active = true
    const api = createApi(config, () => token)
    const filters = { project_id: `eq.${projectId}`, order: 'name.asc,id.asc' }
    api.allRows<Building>('buildings', { ...filters, select: 'id,name,site_model' }).catch(reason => {
      if (reason instanceof ApiError && reason.status === 400) return api.allRows<Building>('buildings', { ...filters, select: 'id,name' })
      throw reason
    }).then(data => {
      if (active) { setBuildings(data); setBuilding(current => data.some(item => item.id === current) ? current : data[0]?.id ?? ''); setBuildingLoading(false); setBuildingError('') }
    }).catch(reason => {
      if (!active) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else { setBuildingLoading(false); setBuildingError('Impossibile caricare i condomini. Controlla la connessione e riprova.') }
    })
    return () => { active = false }
  }, [config, token, projectId, onExpired, retry])
  useEffect(() => {
    if (!building) return
    let active = true
    const api = createApi(config, () => token)
    const scope = { project_id: `eq.${projectId}`, building_id: `eq.${building}` }
    Promise.all([
      api.allRows<Unit>('water_units', { ...scope, select: 'id,label,section', order: 'id.asc' }),
      api.allRows<Consumption>('water_consumption', { ...scope, select: 'id,unit_id,kind,period_start,period_end,amount,import_row_id,updated_at', order: 'period_start.desc,id.asc' }),
    ]).then(async ([nextUnits, nextRows]) => {
      let nextSources: ImportRow[] = [], nextImports: Import[] = []
      if (canImport && nextRows.some(row => row.import_row_id)) {
        try {
          [nextSources, nextImports] = await Promise.all([
            api.allRows<ImportRow>('water_import_rows', { ...scope, select: 'id,import_id,source_row', order: 'id.asc' }),
            api.allRows<Import>('water_imports', { ...scope, select: 'id,source_name,source_type,confirmed_at', order: 'id.asc' }),
          ])
        } catch (reason) { if (reason instanceof ApiError && reason.status === 401) throw reason }
      }
      if (active) { setUnits(nextUnits); setRows(nextRows); setSourceRows(nextSources); setImports(nextImports); setDataError(''); setLoading(false) }
    }).catch(reason => {
      if (!active) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else { setDataError('Impossibile caricare i consumi. Controlla la connessione e riprova.'); setLoading(false) }
    })
    return () => { active = false }
  }, [building, config, token, projectId, canImport, onExpired, retry])
  const rawModel = buildings.find(item => item.id === building)?.site_model
  const model = useMemo(() => { try { return rawModel ? parseSiteModel(rawModel) : null } catch { return null } }, [rawModel])
  const block = model?.blocks.find(item => item.id === blockId)
  const scopedUnits = block ? unitsOfBlock(block, units) : units
  const unitIds = new Set(scopedUnits.map(item => item.id))
  const scopedRows = block ? rows.filter(row => unitIds.has(row.unit_id)) : rows
  const periods = [...new Set(rows.map(row => `${row.period_start}|${row.period_end}`))].sort().reverse()
  const visible = scopedRows.filter(row => (!unit || row.unit_id === unit) && (!kind || row.kind === kind) && (!period || `${row.period_start}|${row.period_end}` === period))
  const summary = seasonSummary(unit ? scopedRows.filter(row => row.unit_id === unit) : scopedRows, unit ? scopedUnits.filter(item => item.id === unit) : scopedUnits)
  const ordered = sortRows(visible, units, sort.key, sort.direction)
  const chart = unit ? visible.slice().sort((a, b) => a.period_start.localeCompare(b.period_start)).slice(-50) : []
  const max = Math.max(0, ...chart.map(row => Number(row.amount) || 0))
  const sortedUnits = scopedUnits.slice().sort((a, b) => [a.section, a.label].filter(Boolean).join(' · ').localeCompare([b.section, b.label].filter(Boolean).join(' · '), 'it', { numeric: true }))
  function source(row: Consumption) {
    if (!row.import_row_id) return { title: 'Inserito senza documento', detail: '', confirmed: '' }
    const sourceRow = sourceRows.find(item => item.id === row.import_row_id)
    const imported = imports.find(item => item.id === sourceRow?.import_id)
    const match = sourceRow?.source_row?.match(/^(.+)!([A-Z]{1,3}\d+)$/)
    return { title: imported?.source_name ?? 'Documento non visibile', detail: imported && sourceRow ? match ? `Foglio «${match[1]}» · cella ${match[2]}` : sourceRow.source_row ?? '' : '', confirmed: imported?.confirmed_at?.slice(0, 10) ?? '' }
  }
  function changeSort(key: SortKey) { setSort(current => ({ key, direction: current.key === key ? current.direction === 'desc' ? 'asc' : 'desc' : key === 'unit' ? 'asc' : 'desc' })) }
  function compare(kind: 'cold' | 'hot') {
    if (!summary?.previous) return null
    const text = changeText(summary[kind], summary.previous[kind])
    if (!text) return null
    const startYear = summary.previous.start.slice(0, 4), endYear = summary.previous.end.slice(0, 4)
    const years = startYear === endYear ? startYear : `${startYear}–${endYear.slice(2)}`
    return text === 'come' ? `Come nello stesso periodo ${years}` : `${text} dello stesso periodo ${years}`
  }
  if (showDrafts && building && canImport) return <DraftsView config={config} token={token} projectId={projectId} buildingId={building} buildingName={buildings.find(item => item.id === building)?.name ?? 'questo condominio'} units={units} canEdit={canEdit} userId={userId} onBack={() => { setShowDrafts(false); setRetry(value => value + 1) }} onExpired={onExpired} />
  return <section aria-labelledby="water-heading"><h2 id="water-heading">Consumi d’acqua</h2><p className="lead">Consumi registrati, per periodo e appartamento.</p>
    {buildingLoading ? <p role="status">Caricamento dei condomini…</p> : buildingError || dataError ? <div role="alert"><p>{buildingError || dataError}</p><button className="button secondary" onClick={() => { setBuildingError(''); setDataError(''); setBuildingLoading(true); setLoading(true); setRetry(value => value + 1) }}>Riprova</button></div> : !buildings.length ? <p>Nessun condominio disponibile per questo progetto.</p> : <>
      <div className="object-filters"><label>Condominio<select value={building} onChange={event => { setBuilding(event.target.value); setRows([]); setUnits([]); setUnit(''); setBlockId(null); setKind(''); setPeriod(''); setLoading(true) }}>{buildings.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Appartamento<select value={unit} onChange={event => { const id = event.target.value; setUnit(id); if (id && model) { const selectedUnit = units.find(item => item.id === id); const linked = selectedUnit && model.blocks.find(item => unitsOfBlock(item, [selectedUnit]).length > 0); setBlockId(linked?.id ?? null) } }}><option value="">Tutti</option>{sortedUnits.map(item => <option key={item.id} value={item.id}>{[item.section, item.label].filter(Boolean).join(' · ')}</option>)}</select></label>
      <label>Acqua<select value={kind} onChange={event => setKind(event.target.value)}><option value="">Fredda e calda</option><option value="cold">Fredda (AFS)</option><option value="hot">Calda (ACS)</option></select></label>
      <label>Periodo<select value={period} onChange={event => setPeriod(event.target.value)}><option value="">Tutti</option>{periods.map(value => { const [start, end] = value.split('|'); return <option key={value} value={value}>{date(start)} – {date(end)}</option> })}</select></label></div>
      {canImport && <button className="button secondary" onClick={() => setShowDrafts(true)}>Importazioni da rivedere</button>}
      {!loading && model && <Suspense fallback={<p role="status">Caricamento del modello…</p>}><SiteView key={building} model={model} selected={blockId} onSelect={selectBlock} /></Suspense>}
      {!loading && block && !scopedUnits.length && <p role="status">Nessun appartamento associato a {block.label}. Verifica la sezione nella gestione del condominio.</p>}
      {!loading && !!rawModel && !model && <p role="status">Il modello del complesso non è disponibile. Puoi consultare i consumi nella tabella.</p>}
      {!loading && summary && <section className="water-summary"><h3>Ultimo periodo registrato</h3><p>{date(summary.start)} – {date(summary.end)}</p><p>{summary.cold === null ? 'Acqua fredda non registrata' : `Acqua fredda: ${amount(summary.cold)} m³`}{compare('cold') && ` · ${compare('cold')}`}</p><p>{summary.hot === null ? 'Acqua calda non registrata' : `Acqua calda: ${amount(summary.hot)} m³`}{compare('hot') && ` · ${compare('hot')}`}</p>{!unit && <p>{summary.covered} di {summary.total} appartamenti con dati{summary.missing.length ? ` · Mancano: ${summary.missing.join(', ')}` : ''}</p>}<p>Il riepilogo mostra sempre l’ultimo periodo registrato, indipendentemente dai filtri acqua e periodo.</p></section>}
      {chart.length > 0 && <section className="water-chart"><h3>Andamento per periodo</h3>{visible.length > 50 && <p>Sono mostrati i 50 periodi più recenti.</p>}<ol>{chart.map(row => <li key={row.id}><span>{date(row.period_start)} – {date(row.period_end)} · {row.kind === 'cold' ? 'Fredda' : row.kind === 'hot' ? 'Calda' : row.kind}</span><span className="chart-track" aria-hidden="true"><span className="chart-bar" style={{ width: `${max > 0 ? Math.max(0, Math.min(100, Number(row.amount) / max * 100)) : 0}%` }} /></span><strong>{amount(row.amount)} m³</strong></li>)}</ol></section>}
      {loading || !building ? <p role="status">Caricamento dei consumi…</p> : !visible.length ? <p>Nessun consumo per i filtri selezionati.</p> : <div className="table-scroll" role="region" aria-label="Tabella dei consumi" tabIndex={0}><table><caption>{visible.length} {visible.length === 1 ? 'consumo registrato' : 'consumi registrati'}</caption><thead><tr>{([['Appartamento', 'unit'], ['Periodo', 'period'], ['Acqua', null], ['Consumo', 'amount']] as const).map(([label, key]) => <th key={label} scope="col" aria-sort={key && sort.key === key ? sort.direction === 'asc' ? 'ascending' : 'descending' : undefined}>{key ? <button className="sort-button" onClick={() => changeSort(key)}>{label}</button> : label}</th>)}{canImport && <th scope="col">Origine</th>}</tr></thead><tbody>{ordered.map(row => { const current = units.find(item => item.id === row.unit_id); const origin = canImport ? source(row) : null; const updated = row.updated_at?.slice(0, 10); return <tr key={row.id}><td>{current ? [current.section, current.label].filter(Boolean).join(' · ') : '—'}</td><td>{date(row.period_start)} – {date(row.period_end)}</td><td>{row.kind === 'cold' ? 'Fredda' : row.kind === 'hot' ? 'Calda' : row.kind}</td><td>{amount(row.amount)} m³</td>{origin && <td>{origin.title}{origin.detail && <small className="source-detail">{origin.detail}</small>}{updated && updated !== origin.confirmed && <small className="source-detail">Aggiornato il {date(updated)}</small>}</td>}</tr> })}</tbody></table></div>}
      
    </>}
  </section>
}
