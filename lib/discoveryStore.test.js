import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDiscoveryStore } from './discoveryStore.js';

const HOUR = 60 * 60_000;

function storeAt(start = 0) {
  let clock = start;
  let counter = 0;
  const store = createDiscoveryStore({ now: () => clock, newId: () => `search-${(counter += 1)}` });
  return { store, advance: (ms) => (clock += ms) };
}

const search = { city: 'Coimbra', term: 'barbearia', items: [{ placeId: 'A' }, { placeId: 'B' }], results: [{ placeId: 'A' }] };

test('saves a search and finds its places by id', () => {
  const { store } = storeAt();
  const id = store.save(search);
  const entry = store.get(id);
  assert.equal(entry.city, 'Coimbra');
  assert.deepEqual(entry.items.get('B'), { placeId: 'B' });
  assert.equal(entry.jobs.size, 0);
});

test('forgets searches after two hours', () => {
  const { store, advance } = storeAt();
  const id = store.save(search);
  advance(2 * HOUR - 1);
  assert.ok(store.get(id));
  advance(2);
  assert.equal(store.get(id), null);
  assert.equal(store.get('unknown'), null);
});

test('keeps only the 10 most recent searches', () => {
  const { store } = storeAt();
  const ids = Array.from({ length: 11 }, () => store.save(search));
  assert.equal(store.get(ids[0]), null);
  assert.ok(store.get(ids[10]));
});

test('setJob merges the status of a chosen place', () => {
  const { store } = storeAt();
  const id = store.save(search);
  store.setJob(id, 'A', { status: 'queued' });
  store.setJob(id, 'A', { status: 'running', businessId: 'b1' });
  assert.deepEqual(store.get(id).jobs.get('A'), { status: 'running', businessId: 'b1' });
  store.setJob('unknown', 'A', { status: 'done' });
});
