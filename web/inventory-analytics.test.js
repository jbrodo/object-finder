import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { placeOptions, summarizeInventory } from './inventory-analytics.js';

test('inventory summary counts only the building place tree and reports unplaced objects separately', () => {
  const places = [{ id: 'a', parent_id: null }, { id: 'b', parent_id: 'a' }, { id: 'c', parent_id: null }];
  const objects = [{ place_id: 'a', category: 'tools', status: 'active', loaned_to: '' },
    { place_id: 'b', category: 'tools', status: 'archived', loaned_to: 'Anna' },
    { place_id: 'c', category: 'other', status: 'active' }, { place_id: null, category: 'other' }];
  assert.deepEqual(summarizeInventory('a', places, objects), { total: 2, archived: 1, loaned: 1, withoutPlaceInProject: 1, categories: [['tools', 2]] });
  assert.equal(summarizeInventory(null, places, objects).total, 4);
  assert.deepEqual(summarizeInventory(null, places, objects).categories, [['other', 2], ['tools', 2]]);
});

test('places are listed by path without needing a building; linked buildings are named', () => {
  const places = [{ id: 'a', parent_id: null, name: 'Casa' }, { id: 'b', parent_id: 'a', name: 'Cantina' }, { id: 'c', parent_id: null, name: 'Box' },
    { id: 'x', parent_id: 'y', name: 'Ciclo' }, { id: 'y', parent_id: 'x', name: 'Rotto' }];
  assert.deepEqual(placeOptions(places).map(o => o.label), ['Box', 'Casa', 'Casa › Cantina', 'Ciclo › Rotto', 'Rotto › Ciclo']);
  assert.equal(placeOptions(places, [{ name: 'Via Roma 1', place_id: 'a' }]).find(o => o.id === 'a').label, 'Casa (condominio Via Roma 1)');
});
