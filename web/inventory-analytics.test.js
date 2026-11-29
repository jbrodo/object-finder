import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { summarizeInventory } from './inventory-analytics.js';

test('inventory summary counts only the building place tree and reports unplaced objects separately', () => {
  const places = [{ id: 'a', parent_id: null }, { id: 'b', parent_id: 'a' }, { id: 'c', parent_id: null }];
  const objects = [{ place_id: 'a', category: 'tools', status: 'active', loaned_to: '' },
    { place_id: 'b', category: 'tools', status: 'archived', loaned_to: 'Anna' },
    { place_id: 'c', category: 'other', status: 'active' }, { place_id: null, category: 'other' }];
  assert.deepEqual(summarizeInventory('a', places, objects), { total: 2, archived: 1, loaned: 1, withoutPlaceInProject: 1, categories: [['tools', 2]] });
  assert.equal(summarizeInventory(null, places, objects), null);
});
