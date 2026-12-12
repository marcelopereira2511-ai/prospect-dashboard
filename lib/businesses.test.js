import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  stateToRow, rowToState, rowToBusiness, createBusiness, saveBusinessState,
  getBusinessRow, listBusinessRows, updateBusiness, listPlaceIds,
} from './businesses.js';
import { initialState } from './pipeline.js';

const CFG = { url: 'https://x.supabase.co', key: 'k' };
const ID = '123e4567-e89b-12d3-a456-426614174000';
const NOW = new Date('2026-11-04T12:00:00Z');

function stubFetch(t, handler) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const call = { url: String(url), method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers };
    calls.push(call);
    return handler(call);
  });
  return calls;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('stateToRow and rowToState round-trip the research state', () => {
  const state = { ...initialState(), status: 'done', maps: { title: 'Central' }, instagramMissing: true, error: null };
  const row = stateToRow(state, NOW);
  assert.equal(row.instagram_missing, true);
  assert.equal(row.updated_at, NOW.toISOString());
  assert.deepEqual(rowToState(row), state);
});

test('rowToState fills in defaults for a freshly created row', () => {
  const state = rowToState({ status: 'running' });
  assert.equal(state.status, 'running');
  assert.deepEqual(state.competitors, []);
  assert.equal(state.steps.maps.status, 'running');
  assert.equal(state.instagramMissing, false);
});

test('rowToBusiness uses camelCase and defaults', () => {
  const business = rowToBusiness({ id: ID, created_at: 'c', updated_at: NOW.toISOString(), query_name: 'Central', query_city: 'Braga', status: 'done' }, NOW);
  assert.equal(business.name, 'Central');
  assert.equal(business.city, 'Braga');
  assert.equal(business.notes, '');
  assert.equal(business.outcome, null);
  assert.deepEqual(business.competitors, []);
});

test('rowToBusiness reports a search that stopped updating as interrupted', () => {
  const old = new Date(NOW.getTime() - 11 * 60_000).toISOString();
  const recent = new Date(NOW.getTime() - 2 * 60_000).toISOString();
  const row = (updated_at, status = 'running') => ({ id: ID, status, updated_at, query_name: 'x', query_city: 'y' });

  assert.equal(rowToBusiness(row(old), NOW).status, 'failed');
  assert.match(rowToBusiness(row(old), NOW).error, /interrompida/);
  assert.equal(rowToBusiness(row(recent), NOW).status, 'running');
  assert.equal(rowToBusiness(row(old, 'done'), NOW).status, 'done');
});

test('createBusiness inserts the query and returns the new id', async (t) => {
  const calls = stubFetch(t, () => json([{ id: ID }], 201));
  assert.equal(await createBusiness(CFG, { name: 'Central', city: 'Braga' }), ID);
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith('/rest/v1/businesses'));
  assert.equal(calls[0].body.query_name, 'Central');
  assert.equal(calls[0].headers.Prefer, 'return=representation');
});

test('saveBusinessState patches one row by id', async (t) => {
  const calls = stubFetch(t, () => new Response(null, { status: 204 }));
  await saveBusinessState(CFG, ID, { ...initialState(), status: 'done' });
  assert.equal(calls[0].method, 'PATCH');
  assert.ok(calls[0].url.endsWith(`/rest/v1/businesses?id=eq.${ID}`));
  assert.equal(calls[0].body.status, 'done');
});

test('ids are validated before anything is sent', async (t) => {
  const calls = stubFetch(t, () => json([]));
  await assert.rejects(() => saveBusinessState(CFG, 'x; drop table', initialState()), TypeError);
  await assert.rejects(() => getBusinessRow(CFG, '1 or 1=1'), TypeError);
  await assert.rejects(() => updateBusiness(CFG, 'nope', { notes: 'x' }), TypeError);
  assert.equal(calls.length, 0);
});

test('getBusinessRow returns null when the row does not exist', async (t) => {
  stubFetch(t, () => json([]));
  assert.equal(await getBusinessRow(CFG, ID), null);
});

test('listBusinessRows asks for the newest first with a limit', async (t) => {
  const calls = stubFetch(t, () => json([{ id: ID }]));
  assert.deepEqual(await listBusinessRows(CFG, 20), [{ id: ID }]);
  assert.match(calls[0].url, /order=created_at\.desc&limit=20/);
});

test('updateBusiness sends only the fields that were given', async (t) => {
  const calls = stubFetch(t, () => new Response(null, { status: 204 }));
  await updateBusiness(CFG, ID, { notes: 'Ligar quinta' });
  assert.equal(calls[0].body.notes, 'Ligar quinta');
  assert.ok(!('outcome' in calls[0].body));

  await updateBusiness(CFG, ID, { outcome: null });
  assert.equal(calls[1].body.outcome, null);
  assert.ok(!('notes' in calls[1].body));
});

test('updateBusiness saves the pain and the cheat card under their column names', async (t) => {
  const calls = stubFetch(t, () => new Response(null, { status: 204 }));
  await updateBusiness(CFG, ID, { pain: 'perde clientes', callCard: { nome: 'Rui' } });
  assert.equal(calls[0].body.pain, 'perde clientes');
  assert.deepEqual(calls[0].body.call_card, { nome: 'Rui' });
  assert.ok(!('callCard' in calls[0].body));
});

test('listPlaceIds maps each Google place to its sheet, skipping sheets without a place', async (t) => {
  const calls = stubFetch(t, () => json([{ id: 'b1', place_id: 'ChIJ1' }, { id: 'b2', place_id: null }, { id: 'b3', maps: { placeId: 'ChIJ3' } }]));
  const map = await listPlaceIds(CFG);
  assert.deepEqual([...map], [['ChIJ1', 'b1'], ['ChIJ3', 'b3']]);
  assert.match(calls[0].url, /select=id,place_id:maps->>placeId/);
});

test('rowToBusiness exposes the pain and the cheat card, with defaults for old rows', () => {
  const row = { id: ID, updated_at: NOW.toISOString(), query_name: 'x', query_city: 'y', status: 'done' };
  assert.equal(rowToBusiness(row, NOW).pain, '');
  assert.deepEqual(rowToBusiness(row, NOW).callCard, {});
  const edited = rowToBusiness({ ...row, pain: 'dor', call_card: { nome: 'Rui' } }, NOW);
  assert.equal(edited.pain, 'dor');
  assert.deepEqual(edited.callCard, { nome: 'Rui' });
});
