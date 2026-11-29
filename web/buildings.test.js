import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { placeLabel } from './buildings.js';

test('building selector shows the full place path and handles malformed cycles', () => {
  const places = [{ id: 'a', name: 'Casa', parent_id: null }, { id: 'b', name: 'Garage', parent_id: 'a' }];
  assert.equal(placeLabel('b', places), 'Casa › Garage');
  assert.equal(placeLabel('missing', places), '');
  assert.equal(placeLabel('a', [{ id: 'a', name: 'A', parent_id: 'a' }]), 'A');
});
