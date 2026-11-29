import { EXAMPLE_MODEL, formatSiteModel, mountSiteView, parseSiteModel, SiteModelError, updateBlock } from './site-model.js';
import { createMap, searchAddress, validCoords } from './map.js';

const make = (tag, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; return n; };

// Where the building is: found by address search or a click on the map, never typed from memory.
// The coordinates stay editable by hand for precision.
function positionField(building, address, lat, lon) {
  const box = make('fieldset'); box.className = 'building-position';
  box.append(make('legend', 'Posizione sulla mappa (facoltativa)'));
  const search = make('div'); search.className = 'position-search';
  const query = make('input'); query.type = 'search'; query.placeholder = 'Via, numero civico, città'; query.setAttribute('aria-label', 'Cerca l’indirizzo sulla mappa');
  const find = make('button', 'Cerca'); find.type = 'button'; find.className = 'button outlined';
  search.append(query, find);
  const note = make('p', 'La ricerca usa OpenStreetMap (Nominatim): viene inviato solo il testo cercato.'); note.className = 'position-note';
  const results = make('ul'); results.className = 'position-results';
  const mapBox = make('div'); mapBox.className = 'position-map'; mapBox.setAttribute('aria-label', 'Mappa: clicca per scegliere il punto del condominio');
  const state = make('p'); state.className = 'position-state'; state.setAttribute('aria-live', 'polite');
  const actions = make('div'); actions.className = 'position-actions';
  const here = make('button', 'Usa la mia posizione'); here.type = 'button'; here.className = 'button text';
  const clear = make('button', 'Rimuovi il punto'); clear.type = 'button'; clear.className = 'button text';
  actions.append(...(globalThis.navigator?.geolocation ? [here] : []), clear);
  const manual = make('details'); manual.className = 'position-manual'; manual.append(make('summary', 'Coordinate a mano'), lat.parentNode, lon.parentNode);
  box.append(search, note, results, mapBox, state, actions, manual);

  let map = null, L = null, marker = null, starting = null;
  const current = () => { const a = Number(lat.value), b = Number(lon.value); return lat.value && lon.value && validCoords(a, b) ? [a, b] : null; };
  function show() {
    const point = current();
    // The coordinates stay under "Coordinate a mano"; here the point is described, not quoted.
    state.textContent = point ? 'Punto sulla mappa impostato. Per spostarlo, clicca altrove sulla mappa.' : 'Nessun punto: cerca l’indirizzo o clicca sulla mappa.';
    clear.hidden = !point;
    if (!map) return;
    if (point && marker) marker.setLatLng(point);
    else if (point) marker = L.circleMarker(point, { radius: 9, color: '#ffffff', weight: 3, fillColor: '#1f5f8b', fillOpacity: 1 }).addTo(map);
    else if (marker) { marker.remove(); marker = null; }
  }
  function place(a, b, zoom) {
    lat.value = a.toFixed(6); lon.value = b.toFixed(6); show();
    if (map && zoom) map.setView([a, b], Math.max(map.getZoom(), zoom));
  }
  for (const field of [lat, lon]) field.addEventListener('input', () => { show(); const point = current(); if (point && map) map.panTo(point); });
  clear.addEventListener('click', () => { lat.value = ''; lon.value = ''; show(); });
  here.addEventListener('click', () => {
    state.textContent = 'Ricerca della tua posizione…';
    navigator.geolocation.getCurrentPosition(p => place(p.coords.latitude, p.coords.longitude, 18),
      () => { state.textContent = 'Posizione non disponibile: consenti l’accesso alla posizione nel browser o cerca l’indirizzo.'; }, { enableHighAccuracy: true, timeout: 10000 });
  });
  async function runSearch() {
    const text = query.value.trim() || address.value.trim();
    if (text.length < 3) { state.textContent = 'Scrivi almeno via e città.'; return; }
    query.value = text; find.disabled = true; results.replaceChildren(); state.textContent = 'Ricerca dell’indirizzo…';
    try {
      const found = await searchAddress(text);
      if (!found.length) { state.textContent = 'Nessun indirizzo trovato: prova con via, numero e città, oppure clicca sulla mappa.'; return; }
      for (const item of found) {
        const li = make('li'), pick = make('button', item.label); pick.type = 'button'; pick.className = 'button text';
        pick.addEventListener('click', () => { results.replaceChildren(); place(item.lat, item.lon, 18); });
        li.append(pick); results.append(li);
      }
      state.textContent = found.length === 1 ? 'Un indirizzo trovato: sceglilo per spostare il punto.' : `${found.length} indirizzi trovati: scegli quello giusto.`;
    } catch { state.textContent = 'Ricerca non disponibile in questo momento. Clicca sulla mappa per scegliere il punto.'; }
    finally { find.disabled = false; }
  }
  find.addEventListener('click', runSearch);
  query.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); runSearch(); } });
  show();
  return {
    element: box,
    // The map is created when the form becomes visible: Leaflet needs a laid-out container.
    activate() {
      if (map) { map.invalidateSize(); return starting; }
      if (starting) return starting;
      const point = current();
      starting = createMap(mapBox, point ? { lat: point[0], lon: point[1], zoom: 18 } : {}).then(created => {
        ({ map, L } = created); map.on('click', event => place(event.latlng.lat, event.latlng.lng)); show();
      }).catch(() => { mapBox.replaceChildren(make('p', 'Mappa non disponibile: puoi cercare l’indirizzo o scrivere le coordinate.')); });
      return starting;
    },
  };
}

export function placeLabel(id, places) {
  const byId = new Map(places.map(p => [p.id, p])); const seen = new Set(), names = [];
  while (id && byId.has(id) && !seen.has(id)) { seen.add(id); const p = byId.get(id); names.unshift(p.name); id = p.parent_id; }
  return names.join(' › ');
}

// Buildings with their complex model; before migration 024 the column does not exist yet, and the
// buildings load without it.
export async function buildingRows(allRows, filters, fields) {
  try { return { rows: await allRows('buildings', { ...filters, select: `${fields},site_model` }), models: true }; }
  catch (error) {
    if (error?.status !== 400 && error?.code !== '42703') throw error;
    return { rows: await allRows('buildings', { ...filters, select: fields }), models: false };
  }
}

export function createBuildings({ root, context, allRows, request, close }) {
  let epoch = 0, busy = false;
  async function open() {
    const current = ++epoch, project = context().projectId; root.replaceChildren();
    const back = make('button', context().backLabel ?? 'Consumi d’acqua'); back.type = 'button'; back.className = 'button text review-back';
    back.addEventListener('click', () => { if (!busy) { epoch++; close(); } }); root.append(back, make('h1', 'Condomini'));
    root.append(make('p', 'I condomini servono ai consumi d’acqua. Collegarli a un luogo è facoltativo: l’analisi inventario lo indicherà accanto a quel luogo.'));
    const status = make('p', 'Caricamento…'); status.setAttribute('role', 'status'); root.append(status);
    try {
      const [{ rows: buildings, models }, places] = await Promise.all([
        buildingRows(allRows, { project_id: `eq.${project}`, order: 'name.asc,id.asc' }, 'id,name,address,place_id,latitude,longitude'),
        allRows('places', { project_id: `eq.${project}`, select: 'id,name,parent_id', order: 'name.asc,id.asc' }),
      ]);
      if (current !== epoch) return;
      status.textContent = '';
      // Existing buildings first; each opens into its form, and the map loads only when opened.
      root.append(make('h2', 'Condomini del progetto'));
      if (!buildings.length) root.append(make('p', 'Non ci sono ancora condomini: aggiungine uno qui sotto.'));
      for (const building of buildings) {
        const details = make('details'); const title = make('summary', building.name); const { form, position } = formFor(building);
        if (building.address) title.append(make('span', ` · ${building.address}`));
        details.append(title, form, modelEditor(building)); root.append(details);
        details.addEventListener('toggle', () => { if (details.open) position.activate(); });
      }
      const adding = make('details'); adding.className = 'building-add'; adding.open = !buildings.length;
      const { form: newForm, position: newPosition } = formFor(null);
      adding.append(make('summary', 'Aggiungi un condominio'), newForm); root.append(adding);
      adding.addEventListener('toggle', () => { if (adding.open) newPosition.activate(); });
      if (adding.open) newPosition.activate();

      // The complex model: JSON with a live preview. Each block is linked to a staircase through
      // "section", the same text used for the apartments.
      function modelEditor(building) {
        const box = make('section'); box.className = 'model-editor';
        box.append(make('h3', 'Disegno del condominio'));
        if (!models) { box.append(make('p', 'Per disegnare il condominio va applicata la migrazione 024 del database.')); return box; }
        box.append(make('p', 'Il disegno del condominio nella pagina dei consumi: si sceglie una scala, poi un appartamento. Ogni scala del disegno mostra i suoi appartamenti.'));
        const preview = make('div'); preview.className = 'site-preview';
        const label = make('label', 'Disegno (JSON)'); const text = make('textarea'); text.rows = 12; text.spellcheck = false; text.className = 'model-json';
        text.value = building.site_model ? formatSiteModel(building.site_model) : ''; label.append(text);
        const note = make('p'); note.className = 'model-note'; note.setAttribute('role', 'status');
        const actions = make('div'); actions.className = 'model-actions';
        const jsonActions = make('div'); jsonActions.className = 'model-actions';
        const button = (text, className, action, into = actions) => { const b = make('button', text); b.type = 'button'; b.className = `button ${className}`; b.addEventListener('click', action); into.append(b); return b; };
        // Clicking a scala in the preview opens a small form for what people usually change:
        // name, section, floors and roof. Geometry stays in the JSON.
        const blockForm = make('div'); blockForm.className = 'block-form';
        const openBlock = block => {
          blockForm.replaceChildren(); if (!block) return;
          const field = (labelText, input) => { const l = make('label', labelText); l.append(input); return l; };
          const name = make('input'); name.value = block.label; name.maxLength = 80;
          const section = make('input'); section.value = block.section; section.maxLength = 80;
          const floors = make('input'); floors.type = 'number'; floors.min = '1'; floors.max = '40'; floors.value = String(block.floors);
          const roof = make('select'); roof.add(new Option('Piano', 'flat')); roof.add(new Option('A padiglione', 'hip'));
          if (block.footprint.length !== 4 && !block.roofBase) roof.options[1].disabled = true;
          roof.value = block.roof;
          const apply = make('button', 'Applica al disegno'); apply.type = 'button'; apply.className = 'button outlined';
          const closeForm = make('button', 'Chiudi'); closeForm.type = 'button'; closeForm.className = 'button text';
          apply.addEventListener('click', () => {
            try {
              const updated = updateBlock(JSON.parse(text.value), block.id, { label: name.value, section: section.value, floors: Number(floors.value), roof: roof.value });
              text.value = formatSiteModel(updated); show(block.id);
              note.textContent = `${name.value.trim() || 'Scala'} aggiornata nel disegno: premi «Salva disegno» per salvarla.`;
            } catch (error) { note.textContent = error instanceof SiteModelError ? `${error.message}.` : 'Modifica non valida.'; }
          });
          closeForm.addEventListener('click', () => { blockForm.replaceChildren(); show(); });
          const buttons = make('div'); buttons.className = 'model-actions'; buttons.append(apply, closeForm);
          blockForm.append(make('h4', `Modifica ${block.label}`),
            field('Nome', name), field('Sigla della scala (come negli appartamenti)', section), field('Piani', floors), field('Tetto', roof), buttons);
          name.focus?.();
        };
        const show = (selected = null) => {
          if (!text.value.trim()) { preview.replaceChildren(); blockForm.replaceChildren(); note.textContent = 'Nessun disegno: parti dall’esempio e modificalo.'; return null; }
          try {
            const model = parseSiteModel(text.value);
            mountSiteView(preview, model, { selected, prompt: 'Clicca una scala per cambiarne nome, sigla, piani e tetto.', onSelect: openBlock,
              describe: id => { const b = model.blocks.find(x => x.id === id); return b ? `${b.floors} piani${b.section ? ` · sigla «${b.section}»` : ''}` : ''; } });
            note.textContent = ''; return model;
          } catch (error) { note.textContent = error instanceof SiteModelError ? `${error.message}.` : 'Disegno non valido.'; return null; }
        };
        if (!text.value) button('Parti dall’esempio', 'text', () => { text.value = formatSiteModel(EXAMPLE_MODEL); show(); }, jsonActions);
        button('Aggiorna l’anteprima', 'text', () => show(), jsonActions);
        const save = async value => {
          if (busy) return; busy = true; note.textContent = 'Salvataggio…';
          try {
            const query = new URLSearchParams({ id: `eq.${building.id}`, project_id: `eq.${project}` });
            const result = await request(`/rest/v1/buildings?${query}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ site_model: value }) });
            if (!Array.isArray(result) || result.length !== 1) throw new Error();
            building.site_model = value; note.textContent = value ? 'Disegno salvato.' : 'Disegno rimosso.';
          } catch { note.textContent = 'Impossibile salvare il disegno. Serve il ruolo di collaboratore o superiore.'; }
          finally { busy = false; }
        };
        button('Salva disegno', 'outlined', () => { const model = show(); if (model) save(JSON.parse(text.value)); });
        if (building.site_model) button('Rimuovi disegno', 'text danger', () => { if (globalThis.confirm('Rimuovere il disegno del condominio?')) { text.value = ''; show(); save(null); } });
        // The JSON is for whoever draws the geometry: behind a disclosure, open only when there is none yet.
        const advanced = make('details'); advanced.className = 'model-advanced'; advanced.open = !text.value;
        const help = make('p', 'Misure in metri sulla pianta (x verso est, y verso sud). In "blocks" ogni elemento è una scala: "section" è la stessa sigla usata per gli appartamenti. "roof": "hip" per il tetto a padiglione; in "garage" corsie, rampa e locali del piano −1.');
        help.className = 'model-help';
        advanced.append(make('summary', 'Modifica avanzata (JSON)'), help, label, jsonActions);
        box.append(preview, blockForm, note, actions, advanced); show();
        return box;
      }

      function formFor(building) {
        const form = make('form'); form.className = 'building-form';
        const field = (label, type, value) => { const l = make('label', label), i = make('input'); i.type = type; i.value = value ?? ''; l.append(i); form.append(l); return i; };
        const name = field('Nome', 'text', building?.name); name.required = true; name.maxLength = 120;
        const address = field('Indirizzo (facoltativo)', 'text', building?.address); address.maxLength = 500;
        const locationLabel = make('label', 'Luogo collegato (facoltativo, per l’analisi inventario)'), location = make('select');
        location.add(new Option('Nessuno', '')); for (const place of places) location.add(new Option(placeLabel(place.id, places), place.id));
        location.value = building?.place_id || ''; locationLabel.append(location); form.append(locationLabel);
        const lat = field('Latitudine', 'number', building?.latitude); lat.step = 'any'; lat.min = '-90'; lat.max = '90';
        const lon = field('Longitudine', 'number', building?.longitude); lon.step = 'any'; lon.min = '-180'; lon.max = '180';
        const position = positionField(building, address, lat, lon); form.append(position.element);
        const submit = make('button', building ? 'Salva condominio' : 'Crea condominio'); submit.type = 'submit'; submit.className = 'button primary'; form.append(submit);
        form.addEventListener('submit', async event => {
          event.preventDefault(); if (busy) return;
          if (!name.value.trim() || (!!lat.value !== !!lon.value)) { status.textContent = 'Inserisci un nome e, se usi le coordinate, compilale entrambe.'; return; }
          const latitude = lat.value ? Number(lat.value) : null, longitude = lon.value ? Number(lon.value) : null;
          if ((latitude !== null && (!Number.isFinite(latitude) || Math.abs(latitude) > 90)) || (longitude !== null && (!Number.isFinite(longitude) || Math.abs(longitude) > 180))) { status.textContent = 'Controlla le coordinate.'; return; }
          busy = true; submit.disabled = true; status.textContent = 'Salvataggio…';
          try {
            const values = { name: name.value.trim(), address: address.value.trim(), place_id: location.value || null, latitude, longitude };
            const query = new URLSearchParams({ id: `eq.${building?.id}`, project_id: `eq.${project}` });
            const result = await request(building ? `/rest/v1/buildings?${query}` : '/rest/v1/buildings', { method: building ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(building ? values : { ...values, project_id: project }) });
            if (!Array.isArray(result) || result.length !== 1) throw new Error();
            await open();
          } catch { status.textContent = 'Impossibile salvare il condominio. Controlla i permessi e riprova.'; }
          finally { busy = false; submit.disabled = false; }
        });
        return { form, position };
      }
    } catch { if (current === epoch) status.textContent = 'Impossibile caricare i condomini. Torna indietro e riprova.'; }
  }
  return { open, isBusy: () => busy, invalidate() { epoch++; root.replaceChildren(); } };
}
