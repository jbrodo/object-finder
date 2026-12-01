import { useEffect, useState } from 'react'
import { ApiError, createApi } from '../lib/api'
import type { PublicConfig } from '../lib/config'
import { hasCoordinates, placePath, type InventoryObject, type Place } from './domain'
import { LocationMap } from './LocationMap'

type Photo = { id: string; storage_path: string }
type Position = { id: string; latitude: number; longitude: number; accuracy_meters: number | null; source: string; recorded_at: string }
type Props = { object: InventoryObject; places: Place[]; config: PublicConfig; token: string; onBack: () => void; onExpired: () => void }
const day = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('it-IT').format(date) }

function PhotoItem({ photo, name, index, config, token, onExpired }: { photo: Photo; name: string; index: number; config: PublicConfig; token: string; onExpired: () => void }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true, objectUrl = ''
    const path = photo.storage_path.split('/').map(encodeURIComponent).join('/')
    fetch(`${config.url}/storage/v1/object/authenticated/object-photos/${path}`, { headers: { apikey: config.key, Authorization: `Bearer ${token}` }, redirect: 'error' })
      .then(async response => {
        if (response.status === 401) throw new ApiError('Sessione scaduta', 401)
        if (!response.ok) throw new Error('Foto non disponibile')
        const blob = await response.blob()
        if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) }
      }).catch(reason => { if (active) { if (reason instanceof ApiError && reason.status === 401) onExpired(); else setFailed(true) } })
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [config, token, photo.storage_path, onExpired])
  if (failed) return <p>Foto non disponibile.</p>
  if (!url) return <p role="status">Caricamento foto…</p>
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Apri foto ${index + 1} di ${name} in una nuova scheda`}><img src={url} alt={`${name}, foto ${index + 1}`} className="object-photo" /></a>
}

export function ObjectDetail({ object, places, config, token, onBack, onExpired }: Props) {
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [positions, setPositions] = useState<Position[] | null>(null)
  const [photoError, setPhotoError] = useState(false)
  const [historyError, setHistoryError] = useState(false)
  useEffect(() => {
    let active = true
    const api = createApi(config, () => token)
    function failure(reason: unknown, setError: (value: boolean) => void) {
      if (!active) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else setError(true)
    }
    api.allRows<Photo>('object_photos', { object_id: `eq.${object.id}`, select: 'id,storage_path,captured_at,created_at', order: 'created_at.asc,id.asc' }).then(rows => { if (active) setPhotos(rows) }).catch(reason => failure(reason, setPhotoError))
    api.allRows<Position>('locations', { object_id: `eq.${object.id}`, select: 'id,latitude,longitude,accuracy_meters,source,recorded_at', order: 'recorded_at.desc' }).then(rows => { if (active) setPositions(rows.slice(0, 20)) }).catch(reason => failure(reason, setHistoryError))
    return () => { active = false }
  }, [config, token, object.id, onExpired])
  const where = [placePath(object.place_id, places), object.place?.trim()].filter(Boolean).join(' · ')
  const coords = hasCoordinates(object) ? `${object.latitude.toFixed(6)},${object.longitude.toFixed(6)}` : ''
  return <article className="object-detail">
    <button className="button secondary" onClick={onBack}>Torna agli oggetti</button>
    <h2>{object.name || 'Oggetto senza nome'}</h2>
    <div className="detail-grid"><div>
      <section><h3>Dove si trova</h3><p className="location-answer">{where || (coords ? 'Solo posizione GPS' : 'Posizione non indicata')}</p>
        {hasCoordinates(object) ? <><p>{coords}{typeof object.accuracy_meters === 'number' && Number.isFinite(object.accuracy_meters) && object.accuracy_meters > 0 ? ` · ±${Math.round(object.accuracy_meters)} m` : ''}</p><a className="button primary" href={`https://www.google.com/maps/dir/?api=1&destination=${coords}`} target="_blank" rel="noopener noreferrer">Indicazioni <span className="sr-only">(si apre in una nuova scheda)</span></a><LocationMap latitude={object.latitude} longitude={object.longitude} accuracy={object.accuracy_meters} /></> : <p>Nessuna posizione GPS: cercalo nel luogo indicato.</p>}
      </section>
      {object.loaned_to && <section><h3>In prestito</h3><p>{object.loaned_to}{object.loan_due ? ` · da restituire entro il ${day(object.loan_due)}` : ''}</p>{object.loaned_at && <p>Prestato il {day(object.loaned_at)}</p>}</section>}
    </div><div>
      <p>{[object.category, object.status === 'archived' ? 'Archiviato' : ''].filter(Boolean).join(' · ')}</p>
      <section><h3>Foto</h3>{photoError ? <p>Impossibile caricare le foto.</p> : !photos ? <p role="status">Caricamento delle foto…</p> : photos.length === 0 ? <p>Nessuna foto.</p> : <div className="photo-strip">{photos.map((photo, index) => <PhotoItem key={photo.id} photo={photo} index={index} name={object.name} config={config} token={token} onExpired={onExpired} />)}</div>}</section>
      {object.notes?.trim() && <section><h3>Note</h3><p className="object-notes">{object.notes}</p></section>}
      <details><summary>Storico posizioni</summary>{historyError ? <p>Storico non disponibile.</p> : !positions ? <p role="status">Caricamento…</p> : !positions.length ? <p>Nessuna posizione registrata.</p> : <ol>{positions.map(position => <li key={position.id}>{day(position.recorded_at)} · {position.source} · {position.latitude}, {position.longitude}{position.accuracy_meters != null ? ` · ±${Math.round(position.accuracy_meters)} m` : ''}</li>)}</ol>}</details>
      <p>Per spostare, prestare o modificare l’oggetto usa l’app Object Finder sul telefono.</p>
    </div></div>
  </article>
}
