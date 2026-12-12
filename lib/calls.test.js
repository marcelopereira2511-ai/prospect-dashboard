import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCall, updateCall, rowToCall, listCalls } from './calls.js';

const CFG = { url: 'https://x.supabase.co', key: 'k' };
const BUSINESS = '123e4567-e89b-12d3-a456-426614174000';
const CALL = '223e4567-e89b-12d3-a456-426614174001';
const ROW = {
  id: CALL, business_id: BUSINESS, created_at: 'c', updated_at: 'u', script_version: 'v1',
  branch: 'sem', stopped_at: null, result: null, objections: [],
};

function stubFetch(t, handler) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const call = { url: String(url), method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : undefined };
    calls.push(call);
    return handler(call);
  });
  return calls;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('rowToCall uses camelCase and defaults', () => {
  assert.deepEqual(rowToCall({ id: CALL, business_id: BUSINESS, script_version: 'v1' }), {
    id: CALL, businessId: BUSINESS, createdAt: undefined, updatedAt: undefined, scriptVersion: 'v1',
    branch: null, stoppedAt: null, result: null, objections: [],
  });
});

test('createCall inserts the call for the business and returns it', async (t) => {
  const calls = stubFetch(t, () => json([ROW], 201));
  const call = await createCall(CFG, BUSINESS, { scriptVersion: 'v1', branch: 'sem' });
  assert.equal(call.id, CALL);
  assert.ok(calls[0].url.endsWith('/rest/v1/calls'));
  assert.deepEqual(calls[0].body, { business_id: BUSINESS, script_version: 'v1', branch: 'sem' });
});

test('updateCall sends only the given fields with their column names', async (t) => {
  const calls = stubFetch(t, () => json([{ ...ROW, stopped_at: 'dor' }]));
  const call = await updateCall(CFG, CALL, { stoppedAt: 'dor', objections: [{ id: 'preco', at: 'x' }] });
  assert.equal(call.stoppedAt, 'dor');
  assert.equal(calls[0].method, 'PATCH');
  assert.ok(calls[0].url.endsWith(`/rest/v1/calls?id=eq.${CALL}`));
  assert.equal(calls[0].body.stopped_at, 'dor');
  assert.deepEqual(calls[0].body.objections, [{ id: 'preco', at: 'x' }]);
  assert.ok(!('result' in calls[0].body));
  assert.ok(!('branch' in calls[0].body));
});

test('updateCall returns null when the call does not exist', async (t) => {
  stubFetch(t, () => json([]));
  assert.equal(await updateCall(CFG, CALL, { result: 'declined' }), null);
});

test('listCalls returns the calls newest first, optionally of one business', async (t) => {
  const calls = stubFetch(t, () => json([ROW]));
  const all = await listCalls(CFG);
  assert.equal(all[0].id, CALL);
  assert.match(calls[0].url, /calls\?select=\*&order=created_at\.desc&limit=5000$/);

  await listCalls(CFG, { businessId: BUSINESS });
  assert.ok(calls[1].url.endsWith(`&business_id=eq.${BUSINESS}`));
  await assert.rejects(() => listCalls(CFG, { businessId: 'x' }), TypeError);
});

test('ids are validated before anything is sent', async (t) => {
  const calls = stubFetch(t, () => json([]));
  await assert.rejects(() => createCall(CFG, 'x', { scriptVersion: 'v1' }), TypeError);
  await assert.rejects(() => updateCall(CFG, '1 or 1=1', { result: null }), TypeError);
  assert.equal(calls.length, 0);
});
