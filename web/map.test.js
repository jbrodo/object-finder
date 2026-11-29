import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { formatCoords, searchAddress, validCoords } from './map.js';

test('address search sends only the text, spaces calls by a second and keeps valid places', async () => {
  const calls = []; let clock = 10_000; const waits = [];
  const fetchImpl = async (url, options) => { calls.push({ url: new URL(url), options }); return { ok: true, json: async () => [
    { display_name: 'Via Roma 12, Milano', lat: '45.4642', lon: '9.1900' }, { display_name: 'Rotto', lat: 'x', lon: '1' },
  ] }; };
  const deps = { fetchImpl, now: () => clock, wait: async ms => { waits.push(ms); clock += ms; } };
  assert.deepEqual(await searchAddress('  Via Roma 12, Milano ', deps), [{ label: 'Via Roma 12, Milano', lat: 45.4642, lon: 9.19 }]);
  assert.equal(calls[0].url.origin + calls[0].url.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), { q: 'Via Roma 12, Milano', format: 'jsonv2', limit: '5', 'accept-language': 'it' });
  clock += 300; await searchAddress('Via Po 1, Torino', deps);
  assert.deepEqual(waits, [800]);
  assert.deepEqual(await searchAddress('ab', deps), []);
  await assert.rejects(searchAddress('Via Verdi 3', { ...deps, fetchImpl: async () => ({ ok: false, status: 429 }) }), /429/);
});

test('coordinates are checked and shown with five decimals', () => {
  assert.equal(formatCoords(45.464211, 9.19), '45.46421, 9.19000');
  assert.equal(validCoords(91, 0), false); assert.equal(validCoords(45, 181), false); assert.equal(validCoords(45, 9), true);
});
