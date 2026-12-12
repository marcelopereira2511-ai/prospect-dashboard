import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveStaticPath, contentTypeFor } from './static.js';

const ROOT = path.resolve('public');

test('resolveStaticPath maps / to index.html', () => {
  assert.equal(resolveStaticPath(ROOT, '/'), path.join(ROOT, 'index.html'));
});

test('resolveStaticPath resolves normal files and ignores the query string', () => {
  assert.equal(resolveStaticPath(ROOT, '/app.js?v=2'), path.join(ROOT, 'app.js'));
});

test('resolveStaticPath blocks path traversal in every encoding', () => {
  assert.equal(resolveStaticPath(ROOT, '/../.env'), null);
  assert.equal(resolveStaticPath(ROOT, '/%2e%2e/.env'), null);
  assert.equal(resolveStaticPath(ROOT, '/..\\.env'), null);
  assert.equal(resolveStaticPath(ROOT, '/%00.js'), null);
});

test('resolveStaticPath rejects malformed escapes', () => {
  assert.equal(resolveStaticPath(ROOT, '/%E0%A4%A'), null);
});

test('contentTypeFor only knows the file types the app serves', () => {
  assert.match(contentTypeFor('a.js'), /javascript/);
  assert.match(contentTypeFor('a.CSS'), /css/);
  assert.equal(contentTypeFor('a.env'), null);
});
