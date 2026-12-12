import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCallSession } from '../public/call-session.js';

const BUSINESS = '123e4567-e89b-12d3-a456-426614174000';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Fake server: creates calls with increasing ids and records every request. */
function fakeServer(t, { failCreate = 0 } = {}) {
  const requests = [];
  let created = 0;
  let failures = failCreate;
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const request = { url: String(url), method: options.method, body: options.body ? JSON.parse(options.body) : undefined };
    requests.push(request);
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (request.method === 'POST') {
      if (failures > 0) {
        failures -= 1;
        return json({ error: 'Falta uma tabela' }, 502);
      }
      created += 1;
      return json({ call: { id: `call-${created}`, createdAt: '2026-11-05T14:00:00.000Z' } }, 201);
    }
    return json({ call: {} });
  });
  return requests;
}

const session = (onChange) => createCallSession({ businessId: BUSINESS, getScriptVersion: () => 'v1', onChange });
const posts = (requests) => requests.filter((r) => r.method === 'POST');
const patches = (requests) => requests.filter((r) => r.method === 'PATCH');

test('nothing is sent until the first action', async (t) => {
  const requests = fakeServer(t);
  const s = session();
  s.prime('sem');
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(requests.length, 0);
  assert.equal(s.state.branch, 'sem');
});

test('the first action creates the call once and then saves the full state', async (t) => {
  const requests = fakeServer(t);
  const s = session();
  s.prime('com');
  await s.setStoppedAt('dor');

  assert.equal(posts(requests).length, 1);
  assert.deepEqual(posts(requests)[0].body, { scriptVersion: 'v1', branch: 'com' });
  assert.match(posts(requests)[0].url, new RegExp(`/api/businesses/${BUSINESS}/calls$`));
  assert.deepEqual(patches(requests).at(-1).body, { branch: 'com', stoppedAt: 'dor', result: null, objections: [] });
  assert.equal(s.state.id, 'call-1');
});

test('quick actions create a single call and are saved in order', async (t) => {
  const requests = fakeServer(t);
  const s = session();
  s.addObjection('preco', new Date('2026-11-05T14:01:00Z'));
  s.addObjection('fresha', new Date('2026-11-05T14:02:00Z'));
  await s.setResult('callback');

  assert.equal(posts(requests).length, 1);
  assert.ok(patches(requests).every((r) => r.url.endsWith('/api/calls/call-1')));
  const last = patches(requests).at(-1).body;
  assert.deepEqual(last.objections.map((o) => o.id), ['preco', 'fresha']);
  assert.equal(last.result, 'callback');
});

test('the recorder can ask for the call id and gets the same call', async (t) => {
  const requests = fakeServer(t);
  const s = session();
  const [a, b] = await Promise.all([s.ensure(), s.ensure()]);
  assert.equal(a, 'call-1');
  assert.equal(b, 'call-1');
  assert.equal(posts(requests).length, 1);
});

test('a failed creation is reported and retried on the next action', async (t) => {
  const requests = fakeServer(t, { failCreate: 1 });
  const states = [];
  const s = session((state) => states.push(state));
  assert.equal(await s.ensure(), null);
  assert.match(s.state.error, /Falta uma tabela/);

  await s.setStoppedAt('ponte');
  assert.equal(s.state.id, 'call-1');
  assert.equal(s.state.error, null);
  assert.equal(posts(requests).length, 2);
});

test('a manual branch choice is saved and the card no longer overrides it', async (t) => {
  fakeServer(t);
  const s = session();
  s.prime('sem');
  await s.setBranch('com');
  s.prime('sem');
  assert.equal(s.state.branch, 'com');
});

test('"Nova chamada" starts a new call and never writes into the old one', async (t) => {
  const requests = fakeServer(t);
  const s = session();
  await s.setStoppedAt('fecho');
  s.reset();
  assert.equal(s.state.id, null);
  assert.equal(s.state.stoppedAt, null);

  await s.setResult('declined');
  assert.equal(posts(requests).length, 2);
  const lastPatch = patches(requests).at(-1);
  assert.ok(lastPatch.url.endsWith('/api/calls/call-2'));
  assert.equal(lastPatch.body.stoppedAt, null);
  assert.ok(patches(requests).filter((r) => r.url.endsWith('call-1')).every((r) => r.body.result === null));
});
