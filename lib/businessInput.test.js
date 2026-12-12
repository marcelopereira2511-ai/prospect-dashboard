import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNewBusiness, parseBusinessPatch, parseInstagramBody, parseCallCard } from './businessInput.js';

test('parseNewBusiness trims the fields and normalises the Instagram handle', () => {
  const result = parseNewBusiness({ name: '  Barbearia Central ', city: ' Braga ', instagram: ' @Central.Barber ' });
  assert.deepEqual(result, { ok: true, value: { name: 'Barbearia Central', city: 'Braga', instagram: 'central.barber' } });
});

test('parseNewBusiness treats a blank Instagram as not given', () => {
  assert.equal(parseNewBusiness({ name: 'Central', city: 'Braga', instagram: '  ' }).value.instagram, null);
  assert.equal(parseNewBusiness({ name: 'Central', city: 'Braga' }).value.instagram, null);
});

test('parseNewBusiness rejects missing, oversized and malformed values', () => {
  assert.equal(parseNewBusiness(null).ok, false);
  assert.equal(parseNewBusiness({ name: '', city: 'Braga' }).ok, false);
  assert.equal(parseNewBusiness({ name: 'Central', city: '' }).ok, false);
  assert.equal(parseNewBusiness({ name: 'x'.repeat(121), city: 'Braga' }).ok, false);
  assert.equal(parseNewBusiness({ name: 'Cen\u0000tral', city: 'Braga' }).ok, false);
  assert.equal(parseNewBusiness({ name: 42, city: 'Braga' }).ok, false);
  assert.match(parseNewBusiness({ name: 'Central', city: 'Braga', instagram: 'not valid!' }).error, /Instagram/);
});

test('parseBusinessPatch accepts an outcome, a cleared outcome and notes', () => {
  assert.deepEqual(parseBusinessPatch({ outcome: 'callback' }).value, { outcome: 'callback' });
  assert.deepEqual(parseBusinessPatch({ outcome: null }).value, { outcome: null });
  assert.deepEqual(parseBusinessPatch({ notes: 'Ligar quinta' }).value, { notes: 'Ligar quinta' });
  assert.deepEqual(parseBusinessPatch({ outcome: 'declined', notes: 'x', extra: 1 }).value, { outcome: 'declined', notes: 'x' });
});

test('parseBusinessPatch rejects unknown outcomes, bad notes and empty patches', () => {
  assert.equal(parseBusinessPatch({ outcome: 'won' }).ok, false);
  assert.equal(parseBusinessPatch({ notes: 5 }).ok, false);
  assert.equal(parseBusinessPatch({ notes: 'x'.repeat(5001) }).ok, false);
  assert.equal(parseBusinessPatch({}).ok, false);
  assert.equal(parseBusinessPatch(undefined).ok, false);
});

test('parseInstagramBody requires a valid handle', () => {
  assert.deepEqual(parseInstagramBody({ handle: 'https://instagram.com/Central/' }).value, { handle: 'central' });
  assert.equal(parseInstagramBody({ handle: '' }).ok, false);
  assert.equal(parseInstagramBody({}).ok, false);
});

test('parseCallCard keeps only known fields, trimmed, and checks the branch', () => {
  assert.deepEqual(parseCallCard({ nome: ' Rui ', ramo: 'com', elogio: '' }), { ok: true, value: { nome: 'Rui', ramo: 'com', elogio: '' } });
  assert.deepEqual(parseCallCard({}), { ok: true, value: {} });
  assert.equal(parseCallCard({ ramo: 'talvez' }).ok, false);
  assert.match(parseCallCard({ morada: 'x' }).error, /morada/);
  assert.equal(parseCallCard({ nome: 5 }).ok, false);
  assert.equal(parseCallCard({ nome: 'x'.repeat(201) }).ok, false);
  assert.equal(parseCallCard({ nome: 'R\u0000ui' }).ok, false);
  assert.equal(parseCallCard(['nome']).ok, false);
  assert.equal(parseCallCard(null).ok, false);
});

test('parseBusinessPatch accepts the pain and the cheat card', () => {
  assert.deepEqual(parseBusinessPatch({ pain: 'perde clientes quando não atende' }).value, { pain: 'perde clientes quando não atende' });
  assert.deepEqual(parseBusinessPatch({ callCard: { nome: 'Rui' } }).value, { callCard: { nome: 'Rui' } });
  assert.equal(parseBusinessPatch({ pain: 3 }).ok, false);
  assert.equal(parseBusinessPatch({ pain: 'x'.repeat(2001) }).ok, false);
  assert.equal(parseBusinessPatch({ callCard: { ramo: 'x' } }).ok, false);
});
