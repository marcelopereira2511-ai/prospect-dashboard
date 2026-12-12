import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supabaseConfig, SupabaseError, explainSupabaseError, removeRecording } from './supabase.js';

const CFG = { url: 'https://x.supabase.co', key: 'k' };
const ID = '123e4567-e89b-12d3-a456-426614174000';
const AUDIO_PATH = 'tests/abcdefgh-1234/mic.webm';

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Replaces fetch for one test and records every call. */
function stubFetch(t, handler) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const call = { url: String(url), method: options.method ?? 'GET', body: options.body };
    calls.push(call);
    return handler(call);
  });
  return calls;
}

test('supabaseConfig returns null when anything is missing or the URL is not https', () => {
  assert.equal(supabaseConfig({}), null);
  assert.equal(supabaseConfig({ SUPABASE_URL: 'https://x.supabase.co' }), null);
  assert.equal(supabaseConfig({ SUPABASE_URL: 'http://x.supabase.co', SUPABASE_SERVICE_KEY: 'k' }), null);
});

test('supabaseConfig accepts plain http only for a Supabase on this machine', () => {
  const local = supabaseConfig({ SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_SERVICE_KEY: 'k' });
  assert.deepEqual(local, { url: 'http://127.0.0.1:54321', key: 'k' });
  assert.equal(supabaseConfig({ SUPABASE_URL: 'http://127.0.0.1.evil.com', SUPABASE_SERVICE_KEY: 'k' }), null);
  assert.equal(supabaseConfig({ SUPABASE_URL: 'http://localhost@evil.com', SUPABASE_SERVICE_KEY: 'k' }), null);
});

test('supabaseConfig trims whitespace and trailing slashes', () => {
  const cfg = supabaseConfig({ SUPABASE_URL: ' https://x.supabase.co/ ', SUPABASE_SERVICE_KEY: ' k ' });
  assert.deepEqual(cfg, { url: 'https://x.supabase.co', key: 'k' });
});

test('explainSupabaseError points to the key when it is refused', () => {
  const message = explainSupabaseError(new SupabaseError('Upload', 401, 'Invalid API key'));
  assert.match(message, /SUPABASE_SERVICE_KEY/);
});

test('explainSupabaseError recognises a bad key even when Storage answers 400', () => {
  const message = explainSupabaseError(new SupabaseError('Upload', 400, '{"message":"signature verification failed"}'));
  assert.match(message, /SUPABASE_SERVICE_KEY/);
});

test('explainSupabaseError points to schema.sql when the table is missing', () => {
  const detail = '{"code":"PGRST205","message":"Could not find the table \'public.test_recordings\'"}';
  assert.match(explainSupabaseError(new SupabaseError('Insert', 404, detail)), /schema\.sql/);
});

test('explainSupabaseError points to schema.sql when the bucket is missing', () => {
  const detail = '{"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}';
  assert.match(explainSupabaseError(new SupabaseError('Upload', 404, detail)), /schema\.sql/);
});

test('explainSupabaseError points to the URL on network failures', () => {
  assert.match(explainSupabaseError(new TypeError('fetch failed')), /SUPABASE_URL/);
});

test('explainSupabaseError reports timeouts', () => {
  const timeout = new DOMException('The operation timed out.', 'TimeoutError');
  assert.match(explainSupabaseError(timeout), /demorou/);
});

test('explainSupabaseError falls back to the status code', () => {
  assert.match(explainSupabaseError(new SupabaseError('Insert', 500, 'boom')), /500/);
});

test('removeRecording deletes the audio files first and then the row', async (t) => {
  const tracks = [
    { source: 'mic', path: AUDIO_PATH },
    { source: 'system', path: null },
  ];
  const calls = stubFetch(t, ({ method }) =>
    method === 'GET' ? jsonResponse([{ tracks }]) : new Response(null, { status: 200 }),
  );

  const result = await removeRecording(CFG, ID);

  assert.equal(result, 'deleted');
  assert.deepEqual(calls.map((c) => c.method), ['GET', 'DELETE', 'DELETE']);
  assert.ok(calls[1].url.endsWith('/storage/v1/object/recordings'));
  assert.deepEqual(JSON.parse(calls[1].body), { prefixes: [AUDIO_PATH] });
  assert.ok(calls[2].url.includes(`/rest/v1/test_recordings?id=eq.${ID}`));
});

test('removeRecording reports not_found and deletes nothing for an unknown id', async (t) => {
  const calls = stubFetch(t, () => jsonResponse([]));

  assert.equal(await removeRecording(CFG, ID), 'not_found');
  assert.equal(calls.length, 1);
});

test('removeRecording keeps the row when the audio cannot be deleted', async (t) => {
  const calls = stubFetch(t, ({ method, url }) => {
    if (method === 'GET') return jsonResponse([{ tracks: [{ source: 'mic', path: AUDIO_PATH }] }]);
    return url.includes('/storage/') ? new Response('boom', { status: 500 }) : new Response(null, { status: 200 });
  });

  await assert.rejects(() => removeRecording(CFG, ID), SupabaseError);
  assert.equal(calls.length, 2, 'the row must not be deleted after a failed audio delete');
});

test('removeRecording skips Storage when the row has no audio files', async (t) => {
  const calls = stubFetch(t, ({ method }) =>
    method === 'GET' ? jsonResponse([{ tracks: [] }]) : new Response(null, { status: 200 }),
  );

  assert.equal(await removeRecording(CFG, ID), 'deleted');
  assert.deepEqual(calls.map((c) => c.method), ['GET', 'DELETE']);
  assert.ok(!calls[1].url.includes('/storage/'));
});

test('removeRecording never sends malformed paths to Storage', async (t) => {
  const calls = stubFetch(t, ({ method }) =>
    method === 'GET'
      ? jsonResponse([{ tracks: [{ source: 'mic', path: '../../other-bucket/secret.webm' }] }])
      : new Response(null, { status: 200 }),
  );

  await removeRecording(CFG, ID);
  assert.ok(calls.every((c) => !c.url.includes('/storage/')));
});

test('explainSupabaseError points to the SQL files when a column is missing', () => {
  const detail = '{"code":"PGRST204","message":"Could not find the \'call_card\' column of \'businesses\' in the schema cache"}';
  const message = explainSupabaseError(new SupabaseError('PATCH businesses', 400, detail));
  assert.match(message, /phase3\.sql/);
});
