import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXPORT_HEADERS, businessRow, businessesCsv, exportFileName, phoneForCsv } from './exportCsv.js';

const NOW = new Date('2026-11-05T14:05:00Z');
const business = (over = {}) => ({
  id: '123e4567-e89b-12d3-a456-426614174000',
  name: 'Barber Shop Martins',
  city: 'Coimbra',
  status: 'done',
  createdAt: '2026-11-04T09:30:00Z',
  maps: {
    title: 'Barber Shop Martins', address: 'Rua das Flores 12, Coimbra', phone: '+351 912 345 678', website: null,
    mapsUrl: 'https://maps.google.com/?cid=1', rating: 4.6, reviewsCount: 64, imagesCount: 8, unclaimed: true, bookingLinks: [], openingHours: [],
  },
  reviews: { recent90d: 9, lastReviewAt: '2026-11-03T10:00:00Z', ownerReplyRate: 0.1, fetched: 50 },
  instagram: { handle: 'martins.barber', followers: 640, lastPostAt: '2026-08-01T10:00:00Z', externalUrl: null },
  website: null,
  diagnosis: {
    tags: [{ tone: 'weak', label: 'Sem website' }, { tone: 'weak', label: 'Poucas reviews' }, { tone: 'good', label: 'Reviews recentes' }],
    strengths: [{ tagId: 'reviews-active' }],
    age: { since: '2020-06-01T00:00:00Z', source: 'conta de Instagram criada' },
  },
  outcome: 'callback',
  notes: 'Ligar quinta',
  pain: 'perde marcações quando corta',
  callCard: { nome: 'Rui' },
  ...over,
});
const value = (row, header) => row[EXPORT_HEADERS.indexOf(header)];
const calls = [
  { createdAt: '2026-11-05T13:00:00Z', result: 'callback', stoppedAt: 'dor', objections: [{ id: 'preco' }, { id: 'fresha' }] },
  { createdAt: '2026-11-04T10:00:00Z', result: 'no_answer', stoppedAt: null, objections: [] },
];

test('businessRow fills the research data in Portuguese formats', () => {
  const row = businessRow(business(), { now: NOW });
  assert.equal(row.length, EXPORT_HEADERS.length);
  assert.equal(value(row, 'Nome'), 'Barber Shop Martins');
  assert.equal(value(row, 'Telefone'), '00351 912 345 678');
  assert.equal(value(row, 'Nota'), '4,6');
  assert.equal(value(row, 'Reviews'), 64);
  assert.equal(value(row, 'Última review'), '2026-11-03');
  assert.equal(value(row, 'Respostas do dono'), '10%');
  assert.equal(value(row, 'Perfil Google reclamado'), 'Não');
  assert.equal(value(row, 'Instagram'), '@martins.barber');
  assert.equal(value(row, 'Oportunidades'), 'Sem website | Poucas reviews');
  assert.equal(value(row, 'Pontos fortes'), 'Reviews recentes');
  assert.equal(value(row, 'Atividade online desde'), '2020 (conta de Instagram criada)');
});

test('businessRow includes the cheat card, outcome, notes and pain', () => {
  const row = businessRow(business(), { now: NOW });
  assert.equal(value(row, 'Ramo (provável)'), 'Sem plataforma');
  assert.equal(value(row, 'Plataforma'), 'nenhuma detetada');
  assert.equal(value(row, 'Nome do contacto'), 'Rui');
  assert.equal(value(row, 'Elogio'), 'as reviews recentes que vos deixam no Google');
  assert.equal(value(row, 'Resultado'), 'Ligar mais tarde');
  assert.equal(value(row, 'Notas'), 'Ligar quinta');
  assert.equal(value(row, 'Dor'), 'perde marcações quando corta');
  assert.equal(value(row, 'Estado da pesquisa'), 'Concluída');
});

test('businessRow summarises the calls, newest first, with the objection button names', () => {
  const row = businessRow(business(), { calls, objectionNames: { preco: 'Preço' }, now: NOW });
  assert.equal(value(row, 'Chamadas'), 2);
  assert.equal(value(row, 'Última chamada'), '2026-11-05 13:00', 'Lisbon time (UTC+0 in November)');
  assert.equal(value(row, 'Resultado da última chamada'), 'Ligar mais tarde');
  assert.equal(value(row, 'Parou em'), 'Dor');
  assert.equal(value(row, 'Objeções da última chamada'), 'Preço, fresha', 'unknown names fall back to the id');
});

test('businessRow leaves cells empty for a search that failed without data', () => {
  const failed = business({ status: 'failed', maps: null, reviews: null, instagram: null, diagnosis: null, outcome: null, notes: '', pain: '', callCard: {} });
  const row = businessRow(failed, { now: NOW });
  assert.equal(value(row, 'Nome'), 'Barber Shop Martins');
  assert.equal(value(row, 'Telefone'), '');
  assert.equal(value(row, 'Nota'), '');
  assert.equal(value(row, 'Perfil Google reclamado'), '');
  assert.equal(value(row, 'Chamadas'), 0);
  assert.equal(value(row, 'Estado da pesquisa'), 'Falhou');
  assert.ok(row.every((cell) => cell !== undefined && cell !== null));
});

test('businessesCsv writes one line per barbershop plus the header', () => {
  const csv = businessesCsv([business(), business({ id: 'x', name: 'Outra', maps: null })], { callsByBusiness: new Map([[business().id, calls]]), now: NOW });
  const lines = csv.replace('﻿', '').trim().split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('Nome;Cidade;Morada;Telefone'));
  assert.match(lines[1], /;00351 912 345 678;/);
});

test('the rating always has one decimal, like in the app', () => {
  const row = businessRow(business({ maps: { ...business().maps, rating: 4 } }), { now: NOW });
  assert.equal(value(row, 'Nota'), '4,0');
});

test('phoneForCsv swaps the leading + for 00 and keeps other numbers', () => {
  assert.equal(phoneForCsv('+351 239 000 000'), '00351 239 000 000');
  assert.equal(phoneForCsv('239 000 000'), '239 000 000');
  assert.equal(phoneForCsv(null), '');
});

test('exportFileName is ASCII-only and dated', () => {
  assert.equal(exportFileName('ficha Barbearia São João!', NOW), 'ficha-barbearia-sao-joao-2026-11-05.csv');
  assert.equal(exportFileName('fichas', NOW), 'fichas-2026-11-05.csv');
  assert.equal(exportFileName('***', NOW), 'fichas-2026-11-05.csv');
});
