import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { ago, directionsUrl, hasPlace, filterObjects, gpsLine, loanLine, whereLine } from './objects.js';

const places = [{ id: 'h', parent_id: null, name: 'Casa' }, { id: 'c', parent_id: 'h', name: 'Cantina' }, { id: 'b', parent_id: null, name: 'Box' }];
const now = Date.parse('2026-11-29T12:00:00Z');

test('the object answers where first: place path, description, then GPS', () => {
  assert.equal(whereLine({ place_id: 'c', place: ' ripiano alto ' }, places), 'Casa › Cantina · ripiano alto');
  assert.equal(whereLine({ latitude: 45, longitude: 9 }, places), 'Solo posizione GPS');
  assert.equal(whereLine({}, places), 'Posizione non indicata');
  assert.equal(gpsLine({ latitude: 45, longitude: 9, accuracy_meters: 7.6, last_seen_at: '2026-11-26T12:00:00Z', location_source: 'gps' }, now), 'GPS ±8 m · 3 giorni fa');
  assert.equal(gpsLine({ latitude: 45, longitude: 9, location_source: 'manual' }, now), 'Posizione sulla mappa');
  assert.equal(gpsLine({}, now), '');
  assert.equal(ago('2026-11-29T11:30:00Z', now), '30 minuti fa');
});

test('loans say to whom and when they are due, and flag the overdue ones', () => {
  assert.deepEqual(loanLine({ loaned_to: 'Marco', loan_due: '2026-12-10' }, '2026-11-29'), { text: 'In prestito a Marco · da restituire entro il 10/12/2026', overdue: false });
  assert.equal(loanLine({ loaned_to: 'Anna', loan_due: '2026-11-01' }, '2026-11-29').overdue, true);
  assert.equal(loanLine({ loaned_to: ' ' }), null);
});

test('filters search text, include nested places and hide archived objects by default', () => {
  const objects = [
    { id: 1, name: 'Trapano', category: 'Attrezzi', place_id: 'c', status: 'active' },
    { id: 2, name: 'Bici', category: 'Sport', place_id: 'b', status: 'active', loaned_to: 'Marco' },
    { id: 3, name: 'Vecchia radio', category: 'Elettronica', place_id: 'h', status: 'archived' },
  ];
  assert.deepEqual(filterObjects(objects, places, { place: 'h' }).map(o => o.id), [1]);
  assert.deepEqual(filterObjects(objects, places, { place: 'h', archived: true }).map(o => o.id), [1, 3]);
  assert.deepEqual(filterObjects(objects, places, { text: 'marco' }).map(o => o.id), [2]);
  assert.deepEqual(filterObjects(objects, places, { text: 'cantina' }).map(o => o.id), [1]);
  assert.deepEqual(filterObjects(objects, places, { category: 'Sport' }).map(o => o.id), [2]);
});

test('directions lead to the GPS point and carry nothing else', () => {
  assert.equal(directionsUrl(45.4642035, 9.189982), 'https://www.google.com/maps/dir/?api=1&destination=45.464204,9.189982');
});

test('a missing place is told apart from a real answer', () => {
  assert.equal(hasPlace({ place_id: 'c' }), true);
  assert.equal(hasPlace({ place: ' sul ripiano ' }), true);
  assert.equal(hasPlace({ place: '  ', latitude: 45, longitude: 9 }), false);
});
