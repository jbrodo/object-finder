import { useEffect, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'

type Props = { latitude: number; longitude: number; accuracy?: number | null }

export function LocationMap({ latitude, longitude, accuracy }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    const node = container.current
    if (!node) return
    let active = true
    let map: import('leaflet').Map | undefined
    import('leaflet').then(L => {
      if (!active) return
      const point: [number, number] = [latitude, longitude]
      map = L.map(node, { scrollWheelZoom: false }).setView(point, 17)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map)
      L.circleMarker(point, { radius: 9, color: '#fff', weight: 3, fillColor: '#1f5f8b', fillOpacity: 1 }).addTo(map)
      if (typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0) L.circle(point, { radius: accuracy, color: '#1f5f8b', weight: 1, fillOpacity: .08 }).addTo(map)
    }).catch(() => { if (active) setUnavailable(true) })
    return () => { active = false; map?.remove() }
  }, [latitude, longitude, accuracy])
  return <div className="location-map-container"><div ref={container} className="location-map" aria-label="Mappa della posizione dell’oggetto" />{unavailable && <p role="status">Mappa non disponibile. Usa le coordinate o le indicazioni.</p>}</div>
}
