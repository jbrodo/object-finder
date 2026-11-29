import { placeLabel } from './buildings.js';

// Counts the objects in a place and in all the places nested under it; with no place, the whole project.
export function summarizeInventory(rootPlace, places, objects) {
  let found = objects;
  if (rootPlace) {
    const children = new Map();
    for (const p of places) { if (!children.has(p.parent_id)) children.set(p.parent_id, []); children.get(p.parent_id).push(p.id); }
    const reachable = new Set(), queue = [rootPlace];
    while (queue.length) { const id = queue.pop(); if (reachable.has(id)) continue; reachable.add(id); queue.push(...(children.get(id) || [])); }
    found = objects.filter(o => o.place_id && reachable.has(o.place_id));
  }
  const categories = new Map();
  for (const object of found) categories.set(object.category || 'Senza categoria', (categories.get(object.category || 'Senza categoria') || 0) + 1);
  return { total: found.length, archived: found.filter(o => o.status === 'archived').length,
    loaned: found.filter(o => !!o.loaned_to).length,
    withoutPlaceInProject: objects.filter(o => !o.place_id).length,
    categories: [...categories].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'it')) };
}

// "Casa › Cantina › Scaffale", sorted by path; buildings linked to a place are named next to it.
export function placeOptions(places, buildings = []) {
  const linked = new Map();
  for (const b of buildings) if (b.place_id) linked.set(b.place_id, [...(linked.get(b.place_id) ?? []), b.name]);
  return places.map(p => ({ id: p.id, label: (placeLabel(p.id, places) || 'Senza nome') + (linked.has(p.id) ? ` (condominio ${linked.get(p.id).join(', ')})` : '') }))
    .sort((a, b) => a.label.localeCompare(b.label, 'it'));
}

// `embedded`: shown as the main page of a project that has only the inventory analysis, without
// its own back button and title (the page heading and project selector are around it).
export function createInventory({ root, context, allRows, close, embedded = false, controls = null }) {
  let epoch = 0;
  const add = (parent, tag, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; parent.append(n); return n; };
  async function open() {
    const current = ++epoch, project = context().projectId;
    root.replaceChildren();
    if (!embedded) {
      const back = add(root, 'button', 'Indietro'); back.type = 'button'; back.className = 'button text review-back'; back.addEventListener('click', () => { epoch++; close(); });
      add(root, 'h1', 'Analisi inventario'); add(root, 'p', 'Oggetti del progetto, o di un luogo e dei luoghi al suo interno.');
    }
    const status = add(root, 'p', 'Caricamento…'); status.setAttribute('role', 'status');
    try {
      const filter = { project_id: `eq.${project}` };
      const [places, objects, buildings] = await Promise.all([
        allRows('places', { ...filter, select: 'id,parent_id,name', order: 'id.asc' }),
        allRows('objects', { ...filter, select: 'id,place_id,category,status,loaned_to', order: 'id.asc' }),
        // Buildings only add a hint next to their place: the analysis works without them.
        allRows('buildings', { ...filter, select: 'name,place_id', order: 'name.asc' }).catch(() => []),
      ]);
      if (current !== epoch) return;
      status.textContent = '';
      // The place selector sits with the other filters: in the page's filter bar when embedded.
      const box = controls ?? add(root, 'div'); if (!controls) box.className = 'filters inventory-filters';
      box.replaceChildren(); const label = add(box, 'label', 'Luogo'); const choice = add(label, 'select');
      choice.add(new Option('Tutto il progetto', ''));
      for (const option of placeOptions(places, buildings)) choice.add(new Option(option.label, option.id));
      const result = add(root, 'div'); result.className = 'inventory-result';
      const render = () => {
        result.replaceChildren(); const whole = !choice.value;
        const summary = summarizeInventory(choice.value || null, places, objects);
        const tiles = add(result, 'dl'); tiles.className = 'stat-tiles';
        const stats = [[whole ? 'Oggetti nel progetto' : 'Oggetti nel luogo', summary.total], ['In prestito', summary.loaned], ['Archiviati', summary.archived], ['Senza luogo nel progetto', summary.withoutPlaceInProject]];
        for (const [name, value] of stats) { const tile = add(tiles, 'div'); tile.className = 'stat-tile'; add(tile, 'dt', name); add(tile, 'dd', String(value)); }
        add(result, 'h2', 'Categorie');
        if (!summary.categories.length) {
          const empty = add(result, 'p', whole ? 'Nessun oggetto nel progetto.' : 'Nessun oggetto in questo luogo e nei luoghi al suo interno.'); empty.className = 'empty'; return;
        }
        const wrap = add(result, 'div'); wrap.className = 'table-wrap'; const table = add(wrap, 'table'); table.className = 'category-table';
        const head = add(add(table, 'thead'), 'tr'); for (const name of ['Categoria', 'Oggetti']) { const th = add(head, 'th', name); th.scope = 'col'; }
        const body = add(table, 'tbody'); for (const [name, count] of summary.categories) { const tr = add(body, 'tr'); add(tr, 'td', name); add(tr, 'td', String(count)); }
      };
      choice.addEventListener('change', render); render();
    } catch { if (current === epoch) status.textContent = embedded ? 'Impossibile caricare l’inventario. Ricarica la pagina e riprova.' : 'Impossibile caricare l’inventario. Torna indietro e riprova.'; }
  }
  return { open, invalidate() { epoch++; root.replaceChildren(); controls?.replaceChildren(); } };
}
