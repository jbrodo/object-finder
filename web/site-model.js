// Model of a residential complex, drawn as an isometric SVG: buildings extruded from their
// footprints, the lot, the paths between buildings and an underground level (garage) whose lanes
// run under those paths. The model is plain JSON stored on the building (buildings.site_model);
// coordinates are metres on the ground plan, x towards east and y towards south.
//
// {
//   "version": 1,
//   "lot": [[x, y], ...],
//   "floorHeight": 3,
//   "blocks": [{ "id": "a", "label": "Edificio A", "section": "A", "floors": 4, "roof": "flat" | "hip", "footprint": [[x, y], ...] }],
//   "paths": [[[x, y], ...], ...],
//   "garage": { "label": "Autorimessa", "outline": [[x, y], ...], "lanes": [[[x, y], ...]], "ramp": [[x, y], ...],
//               "rooms": [{ "label": "Box 2–8", "kind": "box" | "cantina" | "tecnico", "outline": [[x, y], ...] }] }
// }

const SVG = 'http://www.w3.org/2000/svg';
const MAX_POINTS = 64, MAX_BLOCKS = 20, MAX_POLYGONS = 30, MAX_COORD = 2000;
const COS = Math.cos(Math.PI / 6), SIN = Math.sin(Math.PI / 6);

export class SiteModelError extends Error {}

function polygon(value, what) {
  if (!Array.isArray(value) || value.length < 3 || value.length > MAX_POINTS) throw new SiteModelError(`${what}: servono da 3 a ${MAX_POINTS} punti`);
  return value.map(point => {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(n => Number.isFinite(n) && Math.abs(n) <= MAX_COORD)) throw new SiteModelError(`${what}: ogni punto è [x, y] in metri`);
    return [point[0], point[1]];
  });
}
const polygons = (value, what) => {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_POLYGONS) throw new SiteModelError(`${what}: al massimo ${MAX_POLYGONS} forme`);
  return value.map((item, i) => polygon(item, `${what} ${i + 1}`));
};
const KINDS = ['box', 'cantina', 'tecnico'];
const ROOM_KINDS = { box: 'box auto', cantina: 'cantine', tecnico: 'locale tecnico' };
function rooms(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_POLYGONS * 2) throw new SiteModelError(`Locali: al massimo ${MAX_POLYGONS * 2}`);
  return value.map((room, i) => {
    if (!KINDS.includes(room?.kind)) throw new SiteModelError(`Locale ${i + 1}: "kind" è box, cantina o tecnico`);
    return { label: text(room.label, 60), kind: room.kind, outline: polygon(room.outline, `Locale ${i + 1}`) };
  });
}
const text = (value, max, fallback = '') => (typeof value === 'string' ? value.trim().slice(0, max) : fallback);

// Checks and normalizes a model; throws SiteModelError with a sentence that names the problem.
export function parseSiteModel(input) {
  let raw = input;
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); } catch { throw new SiteModelError('Il testo non è JSON valido'); }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SiteModelError('Il modello deve essere un oggetto JSON');
  if (raw.version !== 1) throw new SiteModelError('Versione del modello non supportata: usa "version": 1');
  if (!Array.isArray(raw.blocks) || !raw.blocks.length || raw.blocks.length > MAX_BLOCKS) throw new SiteModelError(`Servono da 1 a ${MAX_BLOCKS} scale in "blocks"`);
  const floorHeight = raw.floorHeight == null ? 3 : raw.floorHeight;
  if (!Number.isFinite(floorHeight) || floorHeight < 2 || floorHeight > 6) throw new SiteModelError('"floorHeight" va da 2 a 6 metri');
  const ids = new Set();
  const blocks = raw.blocks.map((block, i) => {
    const id = text(block?.id, 40) || `b${i + 1}`;
    if (ids.has(id)) throw new SiteModelError(`Scala ${i + 1}: l’id «${id}» è ripetuto`); ids.add(id);
    const floors = block?.floors;
    if (!Number.isInteger(floors) || floors < 1 || floors > 40) throw new SiteModelError(`Scala ${i + 1}: "floors" è un numero intero da 1 a 40`);
    const footprint = polygon(block.footprint, `Scala ${i + 1}`);
    const roof = block.roof ?? 'flat';
    if (!['flat', 'hip'].includes(roof)) throw new SiteModelError(`Scala ${i + 1}: "roof" è flat o hip`);
    // A hip roof sits on a rectangle: the footprint itself, or "roofBase" when the footprint has
    // small steps (they keep a flat roof).
    const roofBase = block.roofBase == null ? null : polygon(block.roofBase, `Scala ${i + 1}, base del tetto`);
    if (roof === 'hip' && (roofBase ?? footprint).length !== 4) throw new SiteModelError(`Scala ${i + 1}: il tetto a padiglione richiede una pianta rettangolare di 4 punti o una "roofBase" di 4 punti`);
    return { id, label: text(block.label, 80, `Scala ${i + 1}`) || `Scala ${i + 1}`, section: text(block.section, 80), floors, roof, footprint, roofBase };
  });
  let garage = null;
  if (raw.garage != null) {
    const g = raw.garage;
    garage = { label: text(g.label, 80, 'Autorimessa') || 'Autorimessa', outline: polygon(g.outline, 'Autorimessa'),
      lanes: polygons(g.lanes, 'Corsia'), ramp: g.ramp == null ? null : polygon(g.ramp, 'Rampa'), rooms: rooms(g.rooms) };
  }
  return { version: 1, floorHeight, lot: raw.lot == null ? null : polygon(raw.lot, 'Lotto'), blocks, paths: polygons(raw.paths, 'Vialetto'), garage };
}

// The plan is turned so the viewer stands south-south-west of the complex (south at the bottom,
// west faces visible), then drawn in isometric projection; height goes up.
const TURN = -64 * Math.PI / 180, TC = Math.cos(TURN), TS = Math.sin(TURN);
export const toView = ([x, y]) => [x * TC - y * TS, x * TS + y * TC];
export const project = (point, z = 0) => { const [x, y] = toView(point); return [(x - y) * COS, (x + y) * SIN - z]; };

function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) { const [x1, y1] = points[i], [x2, y2] = points[(i + 1) % points.length]; area += x1 * y2 - x2 * y1; }
  return area / 2;
}

// Walls seen from the viewer (south of the drawing): those whose outward normal points towards
// +x or +y, back to front. Works for footprints listed in either direction.
export function visibleWalls(footprint) {
  const positive = signedArea(footprint) > 0;
  const walls = [];
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i], b = footprint[(i + 1) % footprint.length];
    const [ax, ay] = toView(a), [bx, by] = toView(b); const dx = bx - ax, dy = by - ay;
    const normal = positive ? [dy, -dx] : [-dy, dx];
    if (normal[0] + normal[1] > 1e-9) walls.push({ a, b, depth: (ax + ay + bx + by) / 2, light: normal[0] > normal[1] });
  }
  return walls.sort((p, q) => p.depth - q.depth);
}

// Hip roof over a rectangle: a ridge along the longer side, four sloping faces.
export function hipRoof(footprint, rise = 2.2) {
  const [p0, p1, p2, p3] = footprint;
  const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const along = len(p0, p1) >= len(p1, p2);
  const [a0, a1, a2, a3] = along ? [p0, p1, p2, p3] : [p1, p2, p3, p0];
  const long = len(a0, a1), short = len(a1, a2), inset = Math.min(short / 2, long / 2);
  const ux = (a1[0] - a0[0]) / long, uy = (a1[1] - a0[1]) / long;
  const s = mid(a3, a0), e = mid(a1, a2);
  const r0 = [s[0] + ux * inset, s[1] + uy * inset], r1 = [e[0] - ux * inset, e[1] - uy * inset];
  return { ridge: [r0, r1], rise, faces: [[a0, a1, r1, r0], [a1, a2, r1], [a2, a3, r0, r1], [a3, a0, r0]] };
}

const centroid = points => points.reduce(([sx, sy], [x, y]) => [sx + x / points.length, sy + y / points.length], [0, 0]);
// Back to front: the block whose nearest corner is further from the viewer is drawn first.
const nearest = block => Math.max(...block.footprint.map(p => { const [x, y] = toView(p); return x + y; }));
export const drawOrder = blocks => blocks.slice().sort((a, b) => nearest(a) - nearest(b));

// Units of a block: water units whose section matches the block's (case and spacing ignored).
const norm = value => String(value ?? '').trim().toLocaleLowerCase('it').replace(/\s+/g, ' ');
export const unitsOfBlock = (block, units) => (block.section ? units.filter(unit => norm(unit.section) === norm(block.section)) : []);

/**
 * Draws the model into `container`. `level` is 'ground' or 'garage'; `selected` the id of the
 * highlighted block (or 'garage'); `onSelect(id|null)` is called on click or Enter/Space.
 * `describe(id)` returns the accessible description of a block.
 */
export function renderSiteModel(container, model, { level = 'ground', selected = null, onSelect = () => {}, describe = () => '', onRoom = () => {} } = {}) {
  const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
  const pts = (points, z = 0) => points.map(p => project(p, z).map(n => n.toFixed(1)).join(',')).join(' ');
  const h = model.floorHeight, depth = 3.2;
  const all = [...(model.lot ?? []), ...model.blocks.flatMap(b => b.footprint), ...(model.garage?.outline ?? [])];
  const tops = model.blocks.flatMap(b => b.footprint.map(p => project(p, b.floors * h)));
  const bottoms = all.map(p => project(p, -depth - 1));
  const xs = [...tops, ...bottoms].map(p => p[0]), ys = [...tops, ...bottoms].map(p => p[1]);
  const pad = 6, minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
  const svg = svgEl('svg', { viewBox: `${minX.toFixed(1)} ${minY.toFixed(1)} ${(Math.max(...xs) - minX + pad).toFixed(1)} ${(Math.max(...ys) - minY + pad).toFixed(1)}`, class: `site-model level-${level}`, role: 'group' });
  svg.setAttribute('aria-label', level === 'garage' ? 'Disegno del condominio, piano −1' : 'Disegno del condominio');
  const garageView = level === 'garage';

  // The ground slab: its edge shows the underground level's depth.
  const ground = model.lot ?? model.garage?.outline;
  if (ground) {
    for (const wall of visibleWalls(ground)) {
      svg.append(svgEl('polygon', { points: pts([wall.a, wall.b], 0) + ' ' + pts([wall.b, wall.a], -depth), class: wall.light ? 'slab-side light' : 'slab-side' }));
    }
  }
  if (garageView && model.garage) {
    const g = model.garage;
    const area = svgEl('polygon', { points: pts(g.outline, -depth), class: `garage-floor${selected === 'garage' ? ' selected' : ''}` });
    svg.append(area);
    for (const lane of g.lanes) svg.append(svgEl('polygon', { points: pts(lane, -depth), class: 'garage-lane' }));
    for (const room of g.rooms) {
      const shape = svgEl('polygon', { points: pts(room.outline, -depth), class: `garage-room ${room.kind}`, tabindex: 0, role: 'img', 'aria-label': `${room.label}, ${ROOM_KINDS[room.kind]}` });
      const title = svgEl('title'); title.textContent = room.label; shape.append(title); svg.append(shape);
      // Rooms too small for their name tell it on hover or focus, in the info line.
      for (const type of ['mouseenter', 'focus']) shape.addEventListener(type, () => onRoom(room));
      for (const type of ['mouseleave', 'blur']) shape.addEventListener(type, () => onRoom(null));
    }
    for (const room of g.rooms) {
      if (!room.label) continue;
      const [cx, cy] = project(centroid(room.outline), -depth);
      const xs = room.outline.map(p => project(p, -depth)[0]);
      const label = svgEl('text', { x: cx.toFixed(1), y: cy.toFixed(1), class: 'room-label', 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'data-span': (Math.max(...xs) - Math.min(...xs)).toFixed(1) });
      label.textContent = room.label; svg.append(label);
    }
    if (g.ramp) svg.append(svgEl('polygon', { points: pts(g.ramp, -depth / 2), class: 'garage-ramp' }));
    // Ground level as an outline only, so the garage beneath reads through it.
    if (model.lot) svg.append(svgEl('polygon', { points: pts(model.lot, 0), class: 'lot ghost' }));
    for (const path of model.paths) svg.append(svgEl('polygon', { points: pts(path, 0), class: 'path ghost' }));
  } else {
    if (model.lot) svg.append(svgEl('polygon', { points: pts(model.lot, 0), class: 'lot' }));
    for (const path of model.paths) svg.append(svgEl('polygon', { points: pts(path, 0), class: 'path' }));
    if (model.garage?.ramp) svg.append(svgEl('polygon', { points: pts(model.garage.ramp, 0), class: 'garage-ramp' }));
  }

  for (const block of drawOrder(model.blocks)) {
    const top = block.floors * h;
    const group = svgEl('g', { class: `site-block${selected === block.id ? ' selected' : ''}${garageView ? ' ghost' : ''}`, tabindex: garageView ? -1 : 0, role: 'button', 'data-block': block.id });
    group.setAttribute('aria-pressed', String(selected === block.id));
    const title = svgEl('title'); title.textContent = [block.label, describe(block.id)].filter(Boolean).join(' · '); group.append(title);
    for (const wall of visibleWalls(block.footprint)) {
      group.append(svgEl('polygon', { points: pts([wall.a, wall.b], 0) + ' ' + pts([wall.b, wall.a], top), class: wall.light ? 'wall light' : 'wall' }));
      // A band per floor, as the balconies read on the real façades.
      for (let floor = 1; floor < block.floors; floor++) {
        const [x1, y1] = project(wall.a, floor * h), [x2, y2] = project(wall.b, floor * h);
        group.append(svgEl('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), class: 'floor-line' }));
      }
    }
    let labelZ = top;
    if (block.roof === 'hip') {
      if (block.roofBase) group.append(svgEl('polygon', { points: pts(block.footprint, top), class: 'roof flat' }));
      const roof = hipRoof(block.roofBase ?? block.footprint); labelZ = top + roof.rise;
      const ridge = new Set(roof.ridge);
      const height = p => (ridge.has(p) ? top + roof.rise : top);
      const [fx, fy] = toView(centroid(block.roofBase ?? block.footprint));
      const faces = roof.faces.map(face => { const [vx, vy] = toView(centroid(face)); return { face, dx: vx - fx, dy: vy - fy }; })
        .sort((p, q) => (p.dx + p.dy) - (q.dx + q.dy));
      for (const { face, dx, dy } of faces) {
        const points = face.map(p => project(p, height(p)).map(n => n.toFixed(1)).join(',')).join(' ');
        group.append(svgEl('polygon', { points, class: `roof ${dx + dy > 0 ? (dx > dy ? 'front light' : 'front') : 'back'}` }));
      }
    } else group.append(svgEl('polygon', { points: pts(block.footprint, top), class: 'roof' }));
    const [cx, cy] = project(centroid(block.footprint), labelZ);
    const label = svgEl('text', { x: cx.toFixed(1), y: (cy + 1.5).toFixed(1), class: 'block-label', 'text-anchor': 'middle' }); label.textContent = block.label;
    group.append(label);
    if (!garageView) {
      group.addEventListener('click', () => onSelect(selected === block.id ? null : block.id));
      group.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(selected === block.id ? null : block.id); } });
    }
    svg.append(group);
  }
  if (garageView && model.garage && !model.garage.rooms.length) {
    const [cx, cy] = project(centroid(model.garage.outline), -depth);
    const label = svgEl('text', { x: cx.toFixed(1), y: cy.toFixed(1), class: 'block-label garage-label', 'text-anchor': 'middle' }); label.textContent = model.garage.label;
    svg.append(label);
  }
  container.replaceChildren(svg);
  fitLabels(svg);
  return svg;
}

// Labels keep a readable size on screen whatever the drawing's width: font sizes are set in
// drawing units from the rendered scale. A room's name shows only when it fits inside the room;
// otherwise its tooltip and the info line still name it.
export const LABEL_PX = { block: 13, room: 12 };
export function labelSize(px, scale) { return scale > 0 ? px / scale : px; }
export function roomLabelFits(text, spanUnits, scale, px = LABEL_PX.room) { return spanUnits * scale >= text.length * px * 0.56 + 8; }
export function fitLabels(svg) {
  const view = svg.viewBox?.baseVal; const box = svg.getBoundingClientRect?.();
  if (!view?.width || !box?.width) return;
  // The drawing keeps its proportions inside the box (max-height can shrink it): use the smaller scale.
  const scale = Math.min(box.width / view.width, box.height ? box.height / view.height : Infinity);
  for (const label of svg.querySelectorAll('.block-label')) label.style.fontSize = `${labelSize(LABEL_PX.block, scale).toFixed(2)}px`;
  for (const label of svg.querySelectorAll('.room-label')) {
    label.style.fontSize = `${labelSize(LABEL_PX.room, scale).toFixed(2)}px`;
    label.style.display = roomLabelFits(label.textContent, Number(label.getAttribute('data-span')), scale) ? '' : 'none';
  }
}

// A small fictional complex, used as the starting point in the editor and in tests.
export const EXAMPLE_MODEL = {
  version: 1, floorHeight: 3,
  lot: [[0, 0], [70, 0], [70, 40], [50, 62], [0, 62]],
  blocks: [
    { id: 'a', label: 'Scala A', section: 'A', floors: 4, footprint: [[6, 4], [28, 4], [28, 22], [6, 22]] },
    { id: 'b', label: 'Scala B', section: 'B', floors: 4, footprint: [[40, 4], [64, 4], [64, 22], [40, 22]] },
    { id: 'c', label: 'Scala C', section: 'C', floors: 4, footprint: [[6, 32], [34, 32], [34, 40], [16, 40], [16, 48], [34, 48], [34, 56], [6, 56]] },
  ],
  paths: [[[0, 24], [70, 24], [70, 30], [0, 30]], [[30, 0], [38, 0], [38, 24], [30, 24]]],
  garage: { label: 'Autorimessa', outline: [[2, 2], [68, 2], [68, 38], [2, 38]],
    lanes: [[[2, 24], [68, 24], [68, 30], [2, 30]], [[30, 2], [38, 2], [38, 24], [30, 24]]],
    ramp: [[44, 30], [50, 30], [50, 58], [44, 58]] },
};

/**
 * The model with its controls: a switch between the buildings and the underground level, the
 * drawing, and a line saying what is selected. `describe(id)` gives the facts for a block or the
 * garage; `onSelect(block|null)` reports a choice. Returns `{ select(id) }`.
 */
export function mountSiteView(container, model, { describe = () => '', onSelect = () => {}, selected = null, prompt = 'Scegli una scala per vederne i dati.' } = {}) {
  const el = (tag, text, className) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (className) n.className = className; return n; };
  let level = 'ground', current = selected;
  const bar = el('div', null, 'site-bar');
  const switcher = el('div', null, 'view-switch'); switcher.setAttribute('role', 'group'); switcher.setAttribute('aria-label', 'Livello');
  const levels = [['ground', 'Scale'], ...(model.garage ? [['garage', 'Piano −1']] : [])];
  const buttons = levels.map(([key, label]) => {
    const b = el('button', label, 'view-option'); b.type = 'button';
    b.addEventListener('click', () => { if (level === key) return; level = key; if (key === 'garage') choose(null, false); draw(); });
    switcher.append(b); return [key, b];
  });
  const info = el('p', '', 'site-info'); info.setAttribute('aria-live', 'polite');
  const drawing = el('div', null, 'site-drawing');
  // Re-fit the labels when the drawing changes width (window resize, phone rotation).
  if (globalThis.ResizeObserver) new ResizeObserver(() => { const svg = drawing.querySelector('svg'); if (svg) fitLabels(svg); }).observe(drawing);
  if (levels.length > 1) bar.append(switcher);
  bar.append(info); container.replaceChildren(bar, drawing);
  function choose(id, notify = true) {
    current = id; if (notify) onSelect(model.blocks.find(b => b.id === id) ?? null); draw();
  }
  function draw() {
    for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(level === key));
    renderSiteModel(drawing, model, { level, selected: current, describe, onSelect: id => choose(id),
      onRoom: room => { info.textContent = room ? `${room.label} · ${ROOM_KINDS[room.kind]}` : [model.garage.label, describe('garage')].filter(Boolean).join(' · '); } });
    const block = model.blocks.find(b => b.id === current);
    info.textContent = level === 'garage' ? [model.garage.label, describe('garage')].filter(Boolean).join(' · ')
      : block ? [block.label, describe(block.id)].filter(Boolean).join(' · ') : prompt;
  }
  draw();
  return { select: id => choose(id, false) };
}

// Readable JSON for the editor: one [x, y] point per line instead of one number per line.
export const formatSiteModel = model => JSON.stringify(model, null, 1).replace(/\[\s*(-?[\d.e+-]+),\s*(-?[\d.e+-]+)\s*\]/g, '[$1, $2]');

// Changes a scala's name, section, floors or roof in the raw model and returns the new raw object;
// geometry is untouched. Throws SiteModelError when the result would not be a valid model.
export function updateBlock(raw, id, changes) {
  const copy = structuredClone(raw);
  const block = copy.blocks?.find(b => (b.id ?? '') === id); if (!block) throw new SiteModelError(`Scala «${id}» non trovata`);
  const label = String(changes.label ?? block.label ?? '').trim(); const section = String(changes.section ?? block.section ?? '').trim();
  Object.assign(block, { label, section, floors: Number(changes.floors ?? block.floors), roof: changes.roof ?? block.roof ?? 'flat' });
  if (block.roof === 'flat') delete block.roof;
  parseSiteModel(copy);
  return copy;
}
