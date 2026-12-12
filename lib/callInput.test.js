import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNewCall, parseCallPatch } from './callInput.js';

const AT = '2026-11-05T14:05:00.000Z';

test('parseNewCall needs a script version and accepts the call fields', () => {
  assert.deepEqual(parseNewCall({ scriptVersion: 'v1', branch: 'sem' }), { ok: true, value: { scriptVersion: 'v1', branch: 'sem' } });
  assert.equal(parseNewCall({}).ok, false);
  assert.equal(parseNewCall({ scriptVersion: '../v1' }).ok, false);
  assert.equal(parseNewCall({ scriptVersion: 'v1', branch: 'talvez' }).ok, false);
});

test('parseCallPatch accepts where the call stopped, the result and the branch', () => {
  assert.deepEqual(parseCallPatch({ stoppedAt: 'descoberta' }).value, { stoppedAt: 'descoberta' });
  assert.deepEqual(parseCallPatch({ result: 'callback', branch: 'com' }).value, { result: 'callback', branch: 'com' });
  assert.deepEqual(parseCallPatch({ stoppedAt: null, result: null, branch: null }).value, { stoppedAt: null, result: null, branch: null });
});

test('parseCallPatch rejects unknown stages, results and empty patches', () => {
  assert.equal(parseCallPatch({ stoppedAt: 'valor' }).ok, false, '"valor" is a script step but not a "Parou em" option');
  assert.equal(parseCallPatch({ result: 'won' }).ok, false);
  assert.equal(parseCallPatch({}).ok, false);
  assert.equal(parseCallPatch(null).ok, false);
});

test('parseCallPatch keeps the objections with their time, normalised', () => {
  const result = parseCallPatch({ objections: [{ id: 'preco', at: AT }, { id: 'fresha', at: '2026-11-05T14:06:00Z', extra: 1 }] });
  assert.deepEqual(result.value.objections, [
    { id: 'preco', at: AT },
    { id: 'fresha', at: '2026-11-05T14:06:00.000Z' },
  ]);
});

test('parseCallPatch rejects unknown objections, bad times and too many entries', () => {
  assert.equal(parseCallPatch({ objections: [{ id: 'caro', at: AT }] }).ok, false);
  assert.equal(parseCallPatch({ objections: [{ id: 'preco', at: 'ontem' }] }).ok, false);
  assert.equal(parseCallPatch({ objections: [{ id: 'preco' }] }).ok, false);
  assert.equal(parseCallPatch({ objections: 'preco' }).ok, false);
  assert.equal(parseCallPatch({ objections: Array.from({ length: 51 }, () => ({ id: 'preco', at: AT })) }).ok, false);
});
