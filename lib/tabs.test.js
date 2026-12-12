import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabFromHash } from '../public/tabs.js';

test('tabFromHash reads #chamada and #ficha', () => {
  assert.equal(tabFromHash('#chamada'), 'chamada');
  assert.equal(tabFromHash('#ficha'), 'ficha');
  assert.equal(tabFromHash('#CHAMADA'), 'chamada');
});

test('tabFromHash opens the Ficha tab without a hash or with an unknown one', () => {
  assert.equal(tabFromHash(''), 'ficha');
  assert.equal(tabFromHash(undefined), 'ficha');
  assert.equal(tabFromHash('#outra'), 'ficha');
});
