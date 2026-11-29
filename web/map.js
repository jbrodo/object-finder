// Maps for the web app: Leaflet (vendored in vendor/leaflet) with OpenStreetMap tiles, the same
// map data as the Android app. Leaflet is loaded only when a map is shown.
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
export const ITALY = { lat: 42.5, lon: 12.5, zoom: 5 };
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const MIN_INTERVAL_MS = 1100; // Nominatim usage policy: at most one request per second.

let leaflet = null;
export function loadLeaflet() {
  if (!leaflet) {
    if (!document.querySelector('link[data-leaflet]')) {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = './vendor/leaflet/leaflet.css'; css.dataset.leaflet = '';
      document.head.append(css);
    }
    leaflet = import('./vendor/leaflet/leaflet-src.esm.js');
  }
  return leaflet;
}

export async function createMap(container, { lat = ITALY.lat, lon = ITALY.lon, zoom = ITALY.zoom } = {}) {
  const L = await loadLeaflet();
  const map = L.map(container, { scrollWheelZoom: false }).setView([lat, lon], zoom);
  L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
  return { L, map };
}

export const formatCoords = (lat, lon) => `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}`;

export function validCoords(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

// Address search on OpenStreetMap Nominatim. Only the typed text is sent; calls are spaced by at
// least one second, as the service asks.
let lastSearch = 0;
export async function searchAddress(query, { fetchImpl = globalThis.fetch, now = () => Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const text = String(query ?? '').trim();
  if (text.length < 3) return [];
  const delay = lastSearch + MIN_INTERVAL_MS - now();
  if (delay > 0) await wait(delay);
  lastSearch = now();
  const url = `${NOMINATIM}?${new URLSearchParams({ q: text, format: 'jsonv2', limit: '5', 'accept-language': 'it' })}`;
  const response = await fetchImpl(url, { headers: { Accept: 'application/json' }, referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!response.ok) throw new Error(`Nominatim ${response.status}`);
  const results = await response.json();
  return (Array.isArray(results) ? results : [])
    .map(item => ({ label: String(item.display_name ?? ''), lat: Number(item.lat), lon: Number(item.lon) }))
    .filter(item => item.label && validCoords(item.lat, item.lon));
}
