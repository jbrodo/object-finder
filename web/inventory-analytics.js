export function summarizeInventory(buildingPlace, places, objects) {
  if (!buildingPlace) return null;
  const children = new Map();
  for (const p of places) { if (!children.has(p.parent_id)) children.set(p.parent_id, []); children.get(p.parent_id).push(p.id); }
  const reachable = new Set(), queue = [buildingPlace];
  while (queue.length) { const id = queue.pop(); if (reachable.has(id)) continue; reachable.add(id); queue.push(...(children.get(id) || [])); }
  const found = objects.filter(o => o.place_id && reachable.has(o.place_id));
  const categories = new Map();
  for (const object of found) categories.set(object.category || 'Senza categoria', (categories.get(object.category || 'Senza categoria') || 0) + 1);
  return { total: found.length, archived: found.filter(o => o.status === 'archived').length,
    loaned: found.filter(o => !!o.loaned_to).length,
    withoutPlaceInProject: objects.filter(o => !o.place_id).length,
    categories: [...categories].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'it')) };
}

export function createInventory({ root, context, allRows, close }) {
  let epoch = 0;
  const add = (parent, tag, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; parent.append(n); return n; };
  async function open() {
    const current = ++epoch, project = context().projectId;
    root.replaceChildren(); const back = add(root, 'button', 'Torna ai consumi'); back.type = 'button'; back.className = 'button text review-back'; back.addEventListener('click', () => { epoch++; close(); });
    add(root, 'h1', 'Analisi inventario'); add(root, 'p', 'Oggetti associati ai luoghi di un edificio.');
    const status = add(root, 'p', 'Caricamento…'); status.setAttribute('role', 'status');
    try {
      const filter = { project_id: `eq.${project}` };
      const [buildings, places, objects] = await Promise.all([
        allRows('buildings', { ...filter, select: 'id,name,place_id', order: 'name.asc,id.asc' }),
        allRows('places', { ...filter, select: 'id,parent_id,name', order: 'id.asc' }),
        allRows('objects', { ...filter, select: 'id,place_id,category,status,loaned_to', order: 'id.asc' }),
      ]);
      if (current !== epoch) return;
      status.textContent = '';
      if (!buildings.length) { status.textContent = 'Non ci sono edifici nel progetto.'; return; }
      const label = add(root, 'label', 'Edificio'); const choice = add(label, 'select');
      for (const b of buildings) choice.add(new Option(b.name, b.id));
      const result = add(root, 'div');
      const render = () => {
        result.replaceChildren(); const b = buildings.find(item => item.id === choice.value);
        const summary = summarizeInventory(b?.place_id, places, objects);
        if (!summary) { add(result, 'p', 'Questo edificio non è ancora collegato a un luogo strutturato.'); return; }
        const list = add(result, 'dl'); list.className = 'inventory-summary';
        for (const [name, value] of [['Oggetti nell’edificio', summary.total], ['In prestito', summary.loaned], ['Archiviati', summary.archived], ['Senza luogo nel progetto', summary.withoutPlaceInProject]]) {
          add(list, 'dt', name); add(list, 'dd', String(value));
        }
        add(result, 'h2', 'Categorie');
        if (!summary.categories.length) { add(result, 'p', 'Nessun oggetto associato ai luoghi di questo edificio.'); return; }
        const ul = add(result, 'ul'); for (const [name, count] of summary.categories) add(ul, 'li', `${name}: ${count}`);
      };
      choice.addEventListener('change', render); render();
    } catch { if (current === epoch) status.textContent = 'Impossibile caricare l’inventario. Torna ai consumi e riprova.'; }
  }
  return { open, invalidate() { epoch++; root.replaceChildren(); } };
}
