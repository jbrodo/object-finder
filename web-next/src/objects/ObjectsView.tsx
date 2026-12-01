import { useEffect, useState } from 'react'
import { createApi, ApiError } from '../lib/api'
import type { PublicConfig } from '../lib/config'
import { filterObjects, placePath, type Filters, type InventoryObject, type Place } from './domain'
import { ObjectDetail } from './ObjectDetail'
import { ObjectsMap } from './ObjectsMap'

const emptyFilters: Filters = { text: '', place: '', category: '', archived: false }
type Props = { config: PublicConfig; token: string; projectId: string; onExpired: () => void }

export function ObjectsView({ config, token, projectId, onExpired }: Props) {
  const [objects, setObjects] = useState<InventoryObject[]>([])
  const [places, setPlaces] = useState<Place[]>([])
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState<InventoryObject | null>(null)
  const [view, setView] = useState<'list' | 'map'>('list')
  useEffect(() => {
    let active = true
    const api = createApi(config, () => token)
    Promise.all([
      api.allRows<InventoryObject>('objects', { project_id: `eq.${projectId}`, select: 'id,name,category,status,notes,place,place_id,latitude,longitude,accuracy_meters,last_seen_at,location_source,loaned_to,loaned_at,loan_due', order: 'name.asc,id.asc' }),
      api.allRows<Place>('places', { project_id: `eq.${projectId}`, select: 'id,name,parent_id', order: 'name.asc,id.asc' }),
    ]).then(([nextObjects, nextPlaces]) => {
      if (active) { setObjects(nextObjects); setPlaces(nextPlaces); setError(''); setLoading(false) }
    }).catch(reason => {
      if (!active) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else { setError('Impossibile caricare gli oggetti. Controlla la connessione e riprova.'); setLoading(false) }
    })
    return () => { active = false }
  }, [config, token, projectId, onExpired, retry])
  const shown = filterObjects(objects, places, filters)
  const categories = [...new Set(objects.map(object => object.category).filter((value): value is string => !!value))].sort((a, b) => a.localeCompare(b, 'it'))
  function update(patch: Partial<Filters>) { setFilters(current => ({ ...current, ...patch })) }
  if (selected) return <ObjectDetail object={selected} places={places} config={config} token={token} onBack={() => setSelected(null)} onExpired={onExpired} />
  return <section aria-labelledby="objects-heading">
    <h2 id="objects-heading">Oggetti</h2><p className="lead">Dove si trovano le cose del progetto.</p>
    <div className="object-filters">
      <label>Cerca<input type="search" value={filters.text} onChange={event => update({ text: event.target.value })} placeholder="Nome, note, luogo, prestito" /></label>
      <label>Luogo<select value={filters.place} onChange={event => update({ place: event.target.value })}><option value="">Tutti i luoghi</option>{places.map(place => <option value={place.id} key={place.id}>{placePath(place.id, places)}</option>)}</select></label>
      <label>Categoria<select value={filters.category} onChange={event => update({ category: event.target.value })}><option value="">Tutte</option>{categories.map(category => <option key={category}>{category}</option>)}</select></label>
      <label className="checkbox"><input type="checkbox" checked={filters.archived} onChange={event => update({ archived: event.target.checked })} />Mostra archiviati</label>
    </div>
    {loading ? <p role="status">Caricamento degli oggetti…</p> : error ? <div role="alert"><p>{error}</p><button className="button secondary" onClick={() => { setError(''); setLoading(true); setRetry(value => value + 1) }}>Riprova</button></div> : <>
      <p role="status">{shown.length} {shown.length === 1 ? 'oggetto' : 'oggetti'}</p>
      <div className="view-toggle" role="group" aria-label="Vista oggetti"><button className="button secondary" aria-pressed={view === 'list'} onClick={() => setView('list')}>Elenco</button><button className="button secondary" aria-pressed={view === 'map'} onClick={() => setView('map')}>Mappa</button></div>
      {!shown.length ? <p>{objects.length ? 'Nessun oggetto per questi filtri.' : 'Nessun oggetto nel progetto. Registrane uno nell’app Object Finder.'}</p> : view === 'map' ? <ObjectsMap objects={shown} places={places} onSelect={setSelected} /> : <ul className="object-list">{shown.map(object => <li key={object.id}><button className="object-row" onClick={() => setSelected(object)}><strong>{object.name || 'Oggetto senza nome'}</strong><span>{[placePath(object.place_id, places), object.place].filter(Boolean).join(' · ') || 'Posizione non indicata'}</span><small>{[object.category, object.status === 'archived' ? 'Archiviato' : '', object.loaned_to ? `In prestito a ${object.loaned_to}` : ''].filter(Boolean).join(' · ')}</small></button></li>)}</ul>}
    </>}
  </section>
}
