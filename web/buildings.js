const make = (tag, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; return n; };

export function placeLabel(id, places) {
  const byId = new Map(places.map(p => [p.id, p])); const seen = new Set(), names = [];
  while (id && byId.has(id) && !seen.has(id)) { seen.add(id); const p = byId.get(id); names.unshift(p.name); id = p.parent_id; }
  return names.join(' › ');
}

export function createBuildings({ root, context, allRows, request, close }) {
  let epoch = 0, busy = false;
  async function open() {
    const current = ++epoch, project = context().projectId; root.replaceChildren();
    const back = make('button', 'Torna ai consumi'); back.type = 'button'; back.className = 'button text review-back';
    back.addEventListener('click', () => { if (!busy) { epoch++; close(); } }); root.append(back, make('h1', 'Edifici'));
    root.append(make('p', 'Gli edifici servono ai consumi d’acqua. Collegarli a un luogo è facoltativo: l’analisi inventario lo indicherà accanto a quel luogo.'));
    const status = make('p', 'Caricamento…'); status.setAttribute('role', 'status'); root.append(status);
    try {
      const [buildings, places] = await Promise.all([
        allRows('buildings', { project_id: `eq.${project}`, select: 'id,name,address,place_id,latitude,longitude', order: 'name.asc,id.asc' }),
        allRows('places', { project_id: `eq.${project}`, select: 'id,name,parent_id', order: 'name.asc,id.asc' }),
      ]);
      if (current !== epoch) return;
      status.textContent = ''; root.append(make('h2', 'Nuovo edificio'));
      root.append(formFor(null));
      root.append(make('h2', 'Edifici del progetto'));
      if (!buildings.length) root.append(make('p', 'Non ci sono edifici nel progetto.'));
      for (const building of buildings) { const details = make('details'); const title = make('summary', building.name); details.append(title, formFor(building)); root.append(details); }

      function formFor(building) {
        const form = make('form'); form.className = 'building-form';
        const field = (label, type, value) => { const l = make('label', label), i = make('input'); i.type = type; i.value = value ?? ''; l.append(i); form.append(l); return i; };
        const name = field('Nome', 'text', building?.name); name.required = true; name.maxLength = 120;
        const address = field('Indirizzo (facoltativo)', 'text', building?.address); address.maxLength = 500;
        const locationLabel = make('label', 'Luogo strutturato (facoltativo)'), location = make('select');
        location.add(new Option('Nessuno', '')); for (const place of places) location.add(new Option(placeLabel(place.id, places), place.id));
        location.value = building?.place_id || ''; locationLabel.append(location); form.append(locationLabel);
        const lat = field('Latitudine (facoltativa)', 'number', building?.latitude); lat.step = 'any'; lat.min = '-90'; lat.max = '90';
        const lon = field('Longitudine (facoltativa)', 'number', building?.longitude); lon.step = 'any'; lon.min = '-180'; lon.max = '180';
        const submit = make('button', building ? 'Salva edificio' : 'Crea edificio'); submit.type = 'submit'; submit.className = 'button outlined'; form.append(submit);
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
          } catch { status.textContent = 'Impossibile salvare l’edificio. Controlla i permessi e riprova.'; }
          finally { busy = false; submit.disabled = false; }
        });
        return form;
      }
    } catch { if (current === epoch) status.textContent = 'Impossibile caricare gli edifici. Torna ai consumi e riprova.'; }
  }
  return { open, isBusy: () => busy, invalidate() { epoch++; root.replaceChildren(); } };
}
