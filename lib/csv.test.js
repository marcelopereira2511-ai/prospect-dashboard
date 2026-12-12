import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv } from './csv.js';

test('csvCell leaves plain text alone and empties null values', () => {
  assert.equal(csvCell('Barbearia Central'), 'Barbearia Central');
  assert.equal(csvCell(64), '64');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
});

test('csvCell quotes text with separators, quotes or line breaks', () => {
  assert.equal(csvCell('Rua A; 1'), '"Rua A; 1"');
  assert.equal(csvCell('Diz "olá"'), '"Diz ""olá"""');
  assert.equal(csvCell('linha 1\nlinha 2'), '"linha 1\nlinha 2"');
});

test('csvCell stops text from third-party sites running as a formula', () => {
  assert.equal(csvCell('=HYPERLINK("http://evil","x")'), '"\'=HYPERLINK(""http://evil"",""x"")"');
  assert.equal(csvCell('+351 912'), "'+351 912");
  assert.equal(csvCell('-1'), "'-1");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
});

test('toCsv writes a BOM, ";" between columns and Windows line endings', () => {
  const csv = toCsv(['Nome', 'Nota'], [['Central', '4,6'], ['Norte', null]]);
  assert.equal(csv, '﻿Nome;Nota\r\nCentral;4,6\r\nNorte;\r\n');
});
