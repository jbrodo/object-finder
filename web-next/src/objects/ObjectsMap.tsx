import { useEffect, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import { hasCoordinates, placePath, type InventoryObject, type Place } from './domain'

type Props = { objects: InventoryObject[]; places: Place[]; onSelect: (object: InventoryObject) => void }

export function ObjectsMap({ objects, places, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [unavailable, setUnavailable] = useState(false)
  const located = objects.filter(hasCoordinates)
  useEffect(() => {
    const node = container.current
    const points = objects.filter(hasCoordinates)
    if (!node || !points.length) return
    let active = true
    let map: import('leaflet').Map | undefined
    import('leaflet').then(L => {
      if (!active) return
      map = L.map(node, { scrollWheelZoom: false })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map)
      const bounds: [number, number][] = []
      for (const object of points) {
        const point: [number, number] = [object.latitude, object.longitude]
        bounds.push(point)
        const marker = L.circleMarker(point, { radius: 8, color: '#fff', weight: 2, fillColor: object.status === 'archived' ? '#52606d' : '#1f5f8b', fillOpacity: 1 }).addTo(map)
        const popup = document.createElement('div')
        const name = document.createElement('strong'); name.textContent = object.name || 'Oggetto senza nome'
        const location = document.createElement('p'); location.textContent = [placePath(object.place_id, places), object.place].filter(Boolean).join(' · ') || 'Posizione non indicata'
        const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Apri la scheda'; button.addEventListener('click', () => onSelect(object))
        const tooltip = document.createElement('span'); tooltip.textContent = object.name || 'Oggetto senza nome'
        popup.append(name, location, button); marker.bindPopup(popup); marker.bindTooltip(tooltip)
      }
      if (bounds.length === 1) map.setView(bounds[0], 17)
      else map.fitBounds(bounds, { padding: [32, 32], maxZoom: 18 })
    }).catch(() => { if (active) setUnavailable(true) })
    return () => { active = false; map?.remove() }
  }, [objects, places, onSelect])
  return <section aria-label="Mappa degli oggetti">
    {!located.length ? <p>Nessun oggetto con posizione GPS per questi filtri.</p> : <><div className="objects-map" ref={container} aria-label="Mappa degli oggetti con posizione GPS" />{unavailable && <p role="alert">Mappa non disponibile. Usa l’elenco degli oggetti.</p>}</>}
    <p>{objects.length - located.length === 0 ? 'Tutti gli oggetti mostrati hanno una posizione GPS.' : `${objects.length - located.length} oggetti senza posizione GPS compaiono solo nell’elenco.`}</p>
    {located.length > 0 && <details><summary>Oggetti sulla mappa</summary><ul>{located.map(object => <li key={object.id}><button className="map-list-button" onClick={() => onSelect(object)}>{object.name || 'Oggetto senza nome'}</button></li>)}</ul></details>}
  </section>
}
