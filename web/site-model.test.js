import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { drawOrder, EXAMPLE_MODEL, updateBlock, formatSiteModel, hipRoof, labelSize, roomLabelFits, parseSiteModel, project, SiteModelError, unitsOfBlock, visibleWalls } from './site-model.js';

test('the example model is valid and keeps its shapes', () => {
  const model = parseSiteModel(JSON.stringify(EXAMPLE_MODEL));
  assert.equal(model.blocks.length, 3);
  assert.equal(model.blocks[2].footprint.length, 8, 'the C-shaped building keeps all its corners');
  assert.equal(model.garage.lanes.length, 2);
  assert.equal(model.floorHeight, 3);
});

test('a broken model is refused with a sentence naming the problem', () => {
  const bad = (change, message) => assert.throws(() => parseSiteModel({ ...structuredClone(EXAMPLE_MODEL), ...change }), error => error instanceof SiteModelError && message.test(error.message));
  assert.throws(() => parseSiteModel('{'), /JSON valido/);
  bad({ version: 2 }, /Versione/);
  bad({ blocks: [] }, /da 1 a 20 scale/);
  bad({ blocks: [{ id: 'a', floors: 0, footprint: [[0, 0], [1, 0], [1, 1]] }] }, /floors/);
  bad({ blocks: [{ id: 'a', floors: 2, footprint: [[0, 0], [1, 0]] }] }, /da 3 a 64 punti/);
  bad({ blocks: [{ id: 'a', floors: 2, footprint: [[0, 0], [1, 0], [1, 'x']] }] }, /\[x, y\]/);
  bad({ blocks: [{ id: 'a', floors: 2, footprint: [[0, 0], [1, 0], [1, 1]] }, { id: 'a', floors: 2, footprint: [[0, 0], [1, 0], [1, 1]] }] }, /ripetuto/);
  bad({ floorHeight: 10 }, /floorHeight/);
});

test('only the walls facing the viewer are drawn, whatever the order of the corners', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  // Seen from south-south-west: the south wall (y = 10) and the west wall (x = 0) face the viewer.
  const seen = visibleWalls(square).map(w => [w.a, w.b].flat());
  assert.equal(seen.length, 2);
  assert.ok(seen.some(([x1, , x2]) => x1 === 0 && x2 === 0), 'west wall');
  assert.ok(seen.some(([, y1, , y2]) => y1 === 10 && y2 === 10), 'south wall');
  assert.equal(visibleWalls(square.slice().reverse()).length, 2);
});

test('projection and drawing order put the front of the complex last', () => {
  assert.deepEqual(project([0, 0], 3), [0, -3]);
  assert.ok(project([0, 10])[1] > project([0, 0])[1], 'south is towards the bottom');
  assert.ok(project([10, 0])[0] > project([0, 0])[0], 'east is towards the right');
  const order = drawOrder(parseSiteModel(EXAMPLE_MODEL).blocks).map(b => b.id);
  assert.equal(order.at(-1), 'c', 'the southern building is drawn on top');
});

test('a block lists the water units of its staircase', () => {
  const units = [{ id: 1, section: 'a' }, { id: 2, section: ' A ' }, { id: 3, section: 'B' }, { id: 4, section: '' }];
  assert.deepEqual(unitsOfBlock({ section: 'A' }, units).map(u => u.id), [1, 2]);
  assert.deepEqual(unitsOfBlock({ section: '' }, units), []);
});

test('the editor shows one point per line and reads it back unchanged', () => {
  const text = formatSiteModel(EXAMPLE_MODEL);
  assert.match(text, /\[6, 4\]/);
  assert.deepEqual(parseSiteModel(text), parseSiteModel(EXAMPLE_MODEL));
});

test('basement rooms keep their kind and refuse unknown ones', () => {
  const model = structuredClone(EXAMPLE_MODEL);
  model.garage.rooms = [{ label: 'Box 1–4', kind: 'box', outline: [[2, 2], [10, 2], [10, 8], [2, 8]] }];
  assert.equal(parseSiteModel(model).garage.rooms[0].kind, 'box');
  model.garage.rooms[0].kind = 'soffitta';
  assert.throws(() => parseSiteModel(model), /box, cantina o tecnico/);
});

test('a hip roof runs its ridge along the longer side and needs a rectangle', () => {
  const roof = hipRoof([[0, 0], [20, 0], [20, 10], [0, 10]]);
  assert.deepEqual(roof.ridge, [[5, 5], [15, 5]]);
  assert.equal(roof.faces.length, 4);
  const model = structuredClone(EXAMPLE_MODEL); model.blocks[2].roof = 'hip';
  assert.throws(() => parseSiteModel(model), /pianta rettangolare/);
  model.blocks[2].roofBase = [[6, 32], [34, 32], [34, 56], [6, 56]];
  assert.equal(parseSiteModel(model).blocks[2].roofBase.length, 4, 'a stepped footprint takes a hip roof on its rectangle');
  model.blocks[2].roof = 'cupola'; assert.throws(() => parseSiteModel(model), /flat o hip/);
});

test('labels keep at least 12 px on screen and room names show only where they fit', () => {
  assert.equal(labelSize(12, 4), 3, 'a drawing shown at 4 px per unit needs 3-unit text for 12 px');
  assert.equal(labelSize(12, 0.5), 24);
  assert.equal(roomLabelFits('Box 2–8', 20, 4), true);
  assert.equal(roomLabelFits('Centrale termica', 6, 4), false);
});

test('a scala can be renamed and re-floored without touching its geometry', () => {
  const raw = updateBlock(EXAMPLE_MODEL, 'b', { label: 'Scala B (civico 70)', section: 'B', floors: 5, roof: 'hip' });
  const block = raw.blocks.find(b => b.id === 'b');
  assert.deepEqual([block.label, block.floors, block.roof], ['Scala B (civico 70)', 5, 'hip']);
  assert.deepEqual(block.footprint, EXAMPLE_MODEL.blocks[1].footprint);
  assert.equal(EXAMPLE_MODEL.blocks[1].floors, 4, 'the original is not changed');
  assert.throws(() => updateBlock(EXAMPLE_MODEL, 'c', { roof: 'hip' }), /pianta rettangolare/);
  assert.throws(() => updateBlock(EXAMPLE_MODEL, 'a', { floors: 0 }), /floors/);
  assert.equal('roof' in updateBlock(EXAMPLE_MODEL, 'a', { roof: 'flat' }).blocks[0], false);
});
