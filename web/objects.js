// Read-only consultation of the project's objects: list with search and filters, map of GPS
// points, and an object page that answers "where" first (PRODUCT.md, DESIGN.md "Object page").
import { placeLabel } from './buildings.js';
import { createMap, formatCoords } from './map.js';

const OBJECT_FIELDS = 'id,name,category,status,notes,place,place_id,latitude,longitude,accuracy_meters,last_seen_at,location_source,loaned_to,loaned_at,loan_due,updated_at';
const STATUS = { active: 'Attivo', inactive: 'Non attivo', maintenance: 'In manutenzione', archived: 'Archiviato' };
const SOURCES = { gps: 'GPS', phone: 'telefono', manual: 'sulla mappa', ble: 'Bluetooth', uwb: 'UWB', imported: 'importata' };

const formatDay = value => value ? new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value)) : '';

export function ago(value, now = Date.now()) {
  if (!value) return '';
  const minutes = Math.round((now - Date.parse(value)) / 60000);
  const rtf = new Intl.RelativeTimeFormat('it', { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return rtf.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60); if (Math.abs(hours) < 24) return rtf.format(-hours, 'hour');
  const days = Math.round(hours / 24); if (Math.abs(days) < 30) return rtf.format(-days, 'day');
  const months = Math.round(days / 30); if (Math.abs(months) < 12) return rtf.format(-months, 'month');
  return rtf.format(-Math.round(months / 12), 'year');
}

const hasGps = object => Number.isFinite(object.latitude) && Number.isFinite(object.longitude);

// "Casa › Cantina · sul ripiano in alto": the structured place, then the free description.
export function whereLine(object, places) {
  const path = object.place_id ? placeLabel(object.place_id, places) : '';
  const parts = [path, object.place?.trim()].filter(Boolean);
  return parts.length ? parts.join(' · ') : hasGps(object) ? 'Solo posizione GPS' : 'Posizione non indicata';
}

// Whether the object has a place written down: without one the "where" line is a placeholder and
// must not look like an answer.
export const hasPlace = object => Boolean(object.place_id || object.place?.trim());

// "GPS ±8 m · 3 giorni fa"
export function gpsLine(object, now = Date.now()) {
  if (!hasGps(object)) return '';
  const source = SOURCES[object.location_source] ?? 'GPS';
  const accuracy = Number.isFinite(object.accuracy_meters) ? ` ±${Math.round(object.accuracy_meters)} m` : '';
  const when = object.last_seen_at ? ` · ${ago(object.last_seen_at, now)}` : '';
  return `${source === 'GPS' ? 'GPS' : `Posizione ${source}`}${accuracy}${when}`;
}

export function loanLine(object, today = new Date().toISOString().slice(0, 10)) {
  if (!object.loaned_to?.trim()) return null;
  const overdue = Boolean(object.loan_due) && object.loan_due < today;
  const due = object.loan_due ? ` · ${overdue ? 'scaduto il' : 'da restituire entro il'} ${formatDay(object.loan_due + 'T00:00:00')}` : '';
  return { text: `In prestito a ${object.loaned_to.trim()}${due}`, overdue };
}

// Places nested under the chosen one count as inside it.
export function filterObjects(objects, places, { text = '', place = '', category = '', archived = false } = {}) {
  let inside = null;
  if (place) {
    const children = new Map();
    for (const p of places) { if (!children.has(p.parent_id)) children.set(p.parent_id, []); children.get(p.parent_id).push(p.id); }
    inside = new Set(); const queue = [place];
    while (queue.length) { const id = queue.pop(); if (inside.has(id)) continue; inside.add(id); queue.push(...(children.get(id) ?? [])); }
  }
  const needle = text.trim().toLocaleLowerCase('it');
  return objects.filter(object => (archived || object.status !== 'archived')
    && (!inside || inside.has(object.place_id))
    && (!category || object.category === category)
    && (!needle || [object.name, object.notes, object.place, object.category, object.loaned_to, placeLabel(object.place_id, places)]
      .some(value => String(value ?? '').toLocaleLowerCase('it').includes(needle))));
}

// Directions to the object's GPS point: the universal Google Maps link opens the navigation app
// on phones and the route planner on computers. Nothing is sent until the person taps it.
export const directionsUrl = (lat, lon) => `https://www.google.com/maps/dir/?api=1&destination=${Number(lat).toFixed(6)},${Number(lon).toFixed(6)}`;

export function createObjects({ root, controls, context, allRows, downloadPhoto, onPage = () => {} }) {
  let epoch = 0, objects = [], places = [], urls = [], map = null, view = 'list';
  const el = (tag, text, className) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (className) n.className = className; return n; };
  const filters = { text: '', place: '', category: '', archived: false };
  const clearUrls = () => { for (const url of urls) URL.revokeObjectURL(url); urls = []; };
  const dropMap = () => { map?.remove(); map = null; };

  async function open() {
    const current = ++epoch; clearUrls(); dropMap(); const project = context().projectId;
    root.replaceChildren(el('p', 'Caricamento degli oggetti…', 'review-info'));
    try {
      [objects, places] = await Promise.all([
        allRows('objects', { project_id: `eq.${project}`, select: OBJECT_FIELDS, order: 'name.asc,id.asc' }),
        allRows('places', { project_id: `eq.${project}`, select: 'id,name,parent_id', order: 'name.asc,id.asc' }),
      ]);
      if (current !== epoch) return;
      renderControls(); renderList();
    } catch { if (current === epoch) root.replaceChildren(el('p', 'Impossibile caricare gli oggetti. Ricarica la pagina e riprova.', 'empty')); }
  }

  function renderControls() {
    const search = el('label', 'Cerca'); const text = el('input'); text.type = 'search'; text.placeholder = 'Nome, note, luogo, prestito'; text.value = filters.text; search.append(text);
    const placeLabelNode = el('label', 'Luogo', 'secondary-filter'); const place = el('select'); placeLabelNode.append(place);
    place.add(new Option('Tutti i luoghi', ''));
    for (const p of places.map(p => ({ id: p.id, label: placeLabel(p.id, places) })).sort((a, b) => a.label.localeCompare(b.label, 'it'))) place.add(new Option(p.label, p.id));
    place.value = filters.place;
    const categoryLabel = el('label', 'Categoria', 'secondary-filter'); const category = el('select'); categoryLabel.append(category);
    category.add(new Option('Tutte', ''));
    for (const name of [...new Set(objects.map(o => o.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'))) category.add(new Option(name, name));
    category.value = filters.category;
    // On phones Luogo and Categoria fold behind "Altri filtri", which counts the active ones.
    const more = el('button', null, 'button text more-filters'); more.type = 'button'; more.setAttribute('aria-expanded', String(controls.classList?.contains('expanded') ?? false));
    const syncMore = () => { const active = [filters.place, filters.category].filter(Boolean).length; more.textContent = active ? `Altri filtri (${active} ${active === 1 ? 'attivo' : 'attivi'})` : 'Altri filtri'; };
    more.addEventListener('click', () => { const open = more.getAttribute('aria-expanded') !== 'true'; more.setAttribute('aria-expanded', String(open)); controls.classList?.toggle('expanded', open); });
    const update = () => { Object.assign(filters, { text: text.value, place: place.value, category: category.value }); syncMore(); if (view === 'list') renderList(); else renderMap(); };
    text.addEventListener('input', update); place.addEventListener('change', update); category.addEventListener('change', update);
    syncMore(); controls.replaceChildren(search, more, placeLabelNode, categoryLabel);
  }

  function header(shown) {
    const bar = el('div', null, 'objects-bar');
    const count = el('p', `${shown.length} ${shown.length === 1 ? 'oggetto' : 'oggetti'}`, 'objects-count'); count.setAttribute('aria-live', 'polite');
    const archivedLabel = el('label', null, 'objects-archived'); const archived = el('input'); archived.type = 'checkbox'; archived.checked = filters.archived;
    archivedLabel.append(archived, el('span', 'Mostra archiviati'));
    archived.addEventListener('change', () => { filters.archived = archived.checked; if (view === 'list') renderList(); else renderMap(); });
    const switcher = el('div', null, 'view-switch'); switcher.setAttribute('role', 'group'); switcher.setAttribute('aria-label', 'Vista');
    for (const [key, label] of [['list', 'Elenco'], ['map', 'Mappa']]) {
      const b = el('button', label, 'view-option'); b.type = 'button'; b.setAttribute('aria-pressed', String(view === key));
      b.addEventListener('click', () => { if (view === key) return; view = key; if (key === 'list') renderList(); else renderMap(); });
      switcher.append(b);
    }
    bar.append(count, archivedLabel, switcher); return bar;
  }

  function emptyState(shown) {
    if (shown.length) return null;
    const box = el('div', null, 'empty');
    if (!objects.length) box.append(el('strong', 'Nessun oggetto nel progetto'), el('span', 'Gli oggetti si registrano con l’app Object Finder sul telefono e compaiono qui.'));
    else {
      box.append(el('strong', 'Nessun oggetto per questi filtri'), el('span', 'Cambia la ricerca o mostra tutti gli oggetti.'));
      const reset = el('button', 'Azzera ricerca e filtri', 'button text empty-action'); reset.type = 'button';
      reset.addEventListener('click', () => { Object.assign(filters, { text: '', place: '', category: '', archived: false }); renderControls(); renderList(); });
      box.append(reset);
    }
    return box;
  }

  function renderList() {
    epoch++; dropMap(); clearUrls(); view = 'list';
    const shown = filterObjects(objects, places, filters);
    const list = el('ul', null, 'object-list');
    for (const object of shown) {
      const item = el('li'); const link = el('button', null, 'object-row'); link.type = 'button';
      link.append(el('strong', object.name || 'Oggetto senza nome', 'object-name'), el('span', whereLine(object, places), hasPlace(object) ? 'object-where' : 'object-where unknown'));
      const facts = [object.category, STATUS[object.status] && object.status !== 'active' ? STATUS[object.status] : null, gpsLine(object)].filter(Boolean);
      if (facts.length) link.append(el('span', facts.join(' · '), 'object-facts'));
      const loan = loanLine(object); if (loan) link.append(el('span', loan.text, loan.overdue ? 'object-loan overdue' : 'object-loan'));
      link.addEventListener('click', () => showObject(object));
      item.append(link); list.append(item);
    }
    root.replaceChildren(header(shown), emptyState(shown) ?? list);
  }

  async function renderMap() {
    const current = ++epoch; dropMap(); clearUrls(); view = 'map';
    const shown = filterObjects(objects, places, filters); const located = shown.filter(hasGps);
    const box = el('div', null, 'objects-map'); box.setAttribute('aria-label', 'Mappa degli oggetti con posizione GPS');
    const note = el('p', located.length === shown.length ? 'Tutti gli oggetti mostrati hanno una posizione GPS.'
      : `${shown.length - located.length} ${shown.length - located.length === 1 ? 'oggetto non ha' : 'oggetti non hanno'} una posizione GPS e ${shown.length - located.length === 1 ? 'compare' : 'compaiono'} solo nell’elenco.`, 'review-info');
    root.replaceChildren(header(shown), box, note);
    if (!located.length) { box.replaceChildren(el('p', 'Nessun oggetto con posizione GPS per questi filtri.', 'objects-map-empty')); return; }
    try {
      const created = await createMap(box); if (current !== epoch) { created.map.remove(); return; }
      map = created.map; const { L } = created; const bounds = [];
      for (const object of located) {
        const point = [object.latitude, object.longitude]; bounds.push(point);
        const marker = L.circleMarker(point, { radius: 8, color: '#ffffff', weight: 2, fillColor: object.status === 'archived' ? '#52606d' : '#1f5f8b', fillOpacity: 1 }).addTo(map);
        const popup = el('div', null, 'object-popup'); popup.append(el('strong', object.name), el('span', whereLine(object, places), hasPlace(object) ? null : 'object-where unknown'));
        const openButton = el('button', 'Apri la scheda', 'button text'); openButton.type = 'button'; openButton.addEventListener('click', () => showObject(object));
        popup.append(openButton); marker.bindPopup(popup); marker.bindTooltip(object.name);
      }
      if (bounds.length === 1) map.setView(bounds[0], 17); else map.fitBounds(bounds, { padding: [32, 32], maxZoom: 18 });
    } catch { box.replaceChildren(el('p', 'Mappa non disponibile in questo momento: usa l’elenco.', 'objects-map-empty')); }
  }

  function closeObject() { controls.hidden = false; onPage(false); if (view === 'map') renderMap(); else renderList(); }

  // The object page is a view of its own: the list's heading and filters step aside, the name
  // and "where" come first, the way to get there is the main action.
  async function showObject(object) {
    const current = ++epoch; dropMap(); clearUrls();
    controls.hidden = true; onPage(true);
    const back = el('button', 'Oggetti', 'button text review-back'); back.type = 'button';
    back.addEventListener('click', closeObject);
    const page = el('article', null, 'object-page');
    page.append(el('h2', object.name || 'Oggetto senza nome'));
    const main = el('div', null, 'object-main'); const side = el('div', null, 'object-side');
    // Answer panel (DESIGN.md): label, then the answer, then the facts and the action.
    const where = el('section', null, 'answer-panel where'); where.setAttribute('aria-labelledby', `where-${object.id}`);
    const whereTitle = el('h3', 'Dove si trova', 'answer-label'); whereTitle.id = `where-${object.id}`;
    where.append(whereTitle, el('p', whereLine(object, places), hasPlace(object) ? 'answer' : 'answer unknown'));
    if (hasGps(object)) {
      where.append(el('p', `${gpsLine(object)} · ${formatCoords(object.latitude, object.longitude)}`, 'answer-fact'));
      const go = el('a', 'Indicazioni', 'button primary directions'); go.href = directionsUrl(object.latitude, object.longitude); go.target = '_blank'; go.rel = 'noopener';
      go.setAttribute('aria-label', `Indicazioni per raggiungere ${object.name || 'l’oggetto'} (si apre in una nuova scheda)`);
      where.append(go);
    } else where.append(el('p', 'Nessuna posizione GPS: cercalo nel luogo indicato.', 'answer-fact'));
    const mapBox = hasGps(object) ? el('div', null, 'object-map') : null; if (mapBox) where.append(mapBox);
    main.append(where);
    const loan = loanLine(object);
    if (loan) {
      const panel = el('section', null, loan.overdue ? 'answer-panel loan overdue' : 'answer-panel loan');
      panel.append(el('h3', loan.overdue ? 'Prestito scaduto' : 'In prestito', 'answer-label'), el('p', loan.text.replace(/^In prestito a /, ''), 'answer'));
      if (object.loaned_at) panel.append(el('p', `Prestato il ${formatDay(object.loaned_at)}`, 'answer-fact'));
      main.append(panel);
    }
    const meta = [object.category, STATUS[object.status]].filter(Boolean).join(' · '); if (meta) side.append(el('p', meta, 'object-meta'));
    const photos = el('section', null, 'object-photos'); photos.append(el('h3', 'Foto'), el('p', 'Caricamento delle foto…', 'review-info')); side.append(photos);
    if (object.notes?.trim()) { const notes = el('section', null, 'object-notes'); notes.append(el('h3', 'Note'), el('p', object.notes)); side.append(notes); }
    const history = el('details', null, 'object-history'); const historySummary = el('summary', 'Storico posizioni'); history.append(historySummary); side.append(history);
    side.append(el('p', 'Per spostare, prestare o modificare l’oggetto usa l’app Object Finder sul telefono.', 'review-info'));
    page.append(main, side);
    root.replaceChildren(back, page);
    globalThis.scrollTo?.({ top: 0 });

    if (mapBox) createMap(mapBox, { lat: object.latitude, lon: object.longitude, zoom: 17 }).then(created => {
      if (current !== epoch) { created.map.remove(); return; }
      map = created.map;
      created.L.circleMarker([object.latitude, object.longitude], { radius: 9, color: '#ffffff', weight: 3, fillColor: '#1f5f8b', fillOpacity: 1 }).addTo(map);
      if (Number.isFinite(object.accuracy_meters) && object.accuracy_meters > 0) created.L.circle([object.latitude, object.longitude], { radius: object.accuracy_meters, color: '#1f5f8b', weight: 1, fillOpacity: .08 }).addTo(map);
    }).catch(() => mapBox.replaceChildren(el('p', 'Mappa non disponibile.', 'objects-map-empty')));

    const [photoRows, positions] = await Promise.all([
      allRows('object_photos', { object_id: `eq.${object.id}`, select: 'id,storage_path,captured_at,created_at', order: 'created_at.asc,id.asc' }).catch(() => null),
      allRows('locations', { object_id: `eq.${object.id}`, select: 'id,latitude,longitude,accuracy_meters,source,recorded_at', order: 'recorded_at.desc' }).then(rows => rows.slice(0, 20)).catch(() => null),
    ]);
    if (current !== epoch) return;
    if (!photoRows) photos.replaceChildren(el('h3', 'Foto'), el('p', 'Impossibile caricare le foto.', 'review-info'));
    else if (!photoRows.length) photos.replaceChildren(el('h3', 'Foto'), el('p', 'Nessuna foto.', 'review-info'));
    else {
      const strip = el('div', null, 'photo-strip'); photos.replaceChildren(el('h3', `Foto (${photoRows.length})`), strip);
      for (const [index, photo] of photoRows.entries()) {
        const frame = el('a', null, 'photo-frame'); frame.setAttribute('aria-label', `Foto ${index + 1} di ${photoRows.length}, apri a grandezza piena`); strip.append(frame);
        downloadPhoto(photo.storage_path).then(blob => {
          if (current !== epoch) return;
          const url = URL.createObjectURL(blob); urls.push(url);
          const img = el('img'); img.src = url; img.alt = `${object.name}, foto ${index + 1}`; img.loading = 'lazy';
          frame.href = url; frame.target = '_blank'; frame.rel = 'noopener'; frame.append(img);
        }).catch(() => { if (current === epoch) frame.append(el('span', 'Foto non disponibile', 'photo-missing')); });
      }
    }
    if (!positions) historySummary.textContent = 'Storico posizioni · non disponibile';
    else {
      historySummary.textContent = `Storico posizioni · ${positions.length ? `${positions.length}${positions.length === 20 ? '+' : ''} registrate` : 'nessuna'}`;
      if (positions.length) {
        const list = el('ol', null, 'history-list');
        for (const p of positions) list.append(el('li', `${formatDay(p.recorded_at)} · ${SOURCES[p.source] ?? p.source} · ${formatCoords(p.latitude, p.longitude)}${Number.isFinite(p.accuracy_meters) ? ` · ±${Math.round(p.accuracy_meters)} m` : ''}`));
        history.append(list);
      }
    }
  }

  return { open, invalidate() { epoch++; dropMap(); clearUrls(); root.replaceChildren(); controls.replaceChildren(); controls.hidden = false; onPage(false); } };
}
