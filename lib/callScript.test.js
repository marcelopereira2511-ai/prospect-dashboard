import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fillTemplate, templateFields, dayIndex, parseHours, breakOf, todayBreakLabel, nextOpenDay,
  suggestHours, closingSlots, detectPlatform, pickPraise, buildCard, templateValues,
  scriptFlags, isVisible, stepBlocks, objectionBlocks,
} from '../public/call-script.js';

// Real format from the Apify scraper (Barber Shop Martins).
const MARTINS = [
  { day: 'segunda-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'terça-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'quarta-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'quinta-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'sexta-feira', hours: '09:30 to 19:00' },
  { day: 'sábado', hours: '09:00 to 12:30, 14:00 to 16:00' },
  { day: 'domingo', hours: 'Encerrado' },
];
// 2026-11-04 is a Wednesday. Local time, like the browser.
const at = (day, hour = 10) => new Date(2026, 10, day, hour, 0);
const WEDNESDAY = at(4);
const THURSDAY = at(5);
const FRIDAY = at(6);
const SATURDAY = at(7);
const SUNDAY = at(8);
const daysAgo = (n, from = WEDNESDAY) => new Date(from.getTime() - n * 86_400_000).toISOString();

/* fillTemplate */

test('fillTemplate replaces known fields and keeps the text around them', () => {
  assert.deepEqual(fillTemplate('Bom dia, é da [barbearia]?', { barbearia: 'Central' }), [
    { text: 'Bom dia, é da ' },
    { field: 'barbearia', value: 'Central' },
    { text: '?' },
  ]);
});

test('fillTemplate marks empty fields as missing so they can be highlighted', () => {
  assert.deepEqual(fillTemplate('[nome], como é?', { nome: '  ' }), [{ field: 'nome', missing: true }, { text: ', como é?' }]);
  assert.deepEqual(fillTemplate('Olá [nome]', {}), [{ text: 'Olá ' }, { field: 'nome', missing: true }]);
});

test('fillTemplate handles repeated fields, fields with spaces and text without fields', () => {
  const segments = fillTemplate('[dia] às [hora A] ou às [hora B], [dia]', { dia: 'segunda', 'hora A': '12:15', 'hora B': '13:30' });
  assert.deepEqual(segments.filter((s) => s.field).map((s) => s.value), ['segunda', '12:15', '13:30', 'segunda']);
  assert.deepEqual(fillTemplate('Sem campos.', {}), [{ text: 'Sem campos.' }]);
  assert.deepEqual(fillTemplate(undefined, {}), []);
});

test('fillTemplate returns values as plain strings, never as markup', () => {
  const [, field] = fillTemplate('Olá [nome]', { nome: '<img src=x onerror=alert(1)>' });
  assert.equal(field.value, '<img src=x onerror=alert(1)>');
});

test('templateFields lists the fields of a line', () => {
  assert.deepEqual(templateFields('Pode ser [dia] às [hora A]?'), ['dia', 'hora A']);
});

/* Opening hours */

test('dayIndex reads Portuguese days with accents and hyphens, and English as a fallback', () => {
  assert.equal(dayIndex('terça-feira'), 2);
  assert.equal(dayIndex('Sábado'), 6);
  assert.equal(dayIndex('sabado'), 6);
  assert.equal(dayIndex('domingo'), 0);
  assert.equal(dayIndex('Monday'), 1);
  assert.equal(dayIndex('feriado'), -1);
  assert.equal(dayIndex(undefined), -1);
});

test('parseHours reads the Apify "to" format and other common ones', () => {
  assert.deepEqual(parseHours('09:30 to 12:00, 14:00 to 18:30').ranges, [{ start: 570, end: 720 }, { start: 840, end: 1110 }]);
  assert.deepEqual(parseHours('09:00–13:00, 14:30–19:00').ranges, [{ start: 540, end: 780 }, { start: 870, end: 1140 }]);
  assert.deepEqual(parseHours('9h00 - 13h00').ranges, [{ start: 540, end: 780 }]);
  assert.equal(parseHours('Encerrado').closed, true);
  assert.equal(parseHours('Fechado').closed, true);
  assert.equal(parseHours('Aberto 24 horas').allDay, true);
  assert.deepEqual(parseHours('').ranges, []);
});

test('breakOf finds the pause between the two shifts', () => {
  assert.deepEqual(breakOf(parseHours('09:30 to 12:00, 14:00 to 18:30')), { start: 720, end: 840 });
  assert.equal(breakOf(parseHours('09:30 to 19:00')), null);
  assert.equal(breakOf(null), null);
});

test("todayBreakLabel shows today's pause, or why there is none", () => {
  assert.equal(todayBreakLabel(MARTINS, WEDNESDAY), 'Ligar 12:00–14:00');
  assert.equal(todayBreakLabel(MARTINS, SATURDAY), 'Ligar 12:30–14:00');
  assert.equal(todayBreakLabel(MARTINS, FRIDAY), 'sem pausa detetada');
  assert.equal(todayBreakLabel(MARTINS, SUNDAY), 'fechado hoje');
  assert.equal(todayBreakLabel([], WEDNESDAY), 'sem horário no Google');
  assert.equal(todayBreakLabel(undefined, WEDNESDAY), 'sem horário no Google');
});

test('nextOpenDay says "amanhã" for tomorrow and skips closed days', () => {
  assert.deepEqual(nextOpenDay(MARTINS, WEDNESDAY), { offset: 1, dayIndex: 4, label: 'amanhã, quinta', pause: { start: 720, end: 840 } });
  const fromSaturday = nextOpenDay(MARTINS, SATURDAY);
  assert.equal(fromSaturday.label, 'segunda');
  assert.equal(fromSaturday.offset, 2);
});

test('nextOpenDay handles a shop open one day a week, and no hours at all', () => {
  const onlyWednesday = [{ day: 'quarta-feira', hours: '09:00 to 13:00, 14:00 to 18:00' }];
  assert.equal(nextOpenDay(onlyWednesday, WEDNESDAY).label, 'quarta da próxima semana');
  assert.equal(nextOpenDay([], WEDNESDAY), null);
});

test('suggestHours: start + 15 min rounded up, end − 30 min rounded down, on the quarter hour', () => {
  assert.deepEqual(suggestHours({ start: 720, end: 840 }), { a: '12:15', b: '13:30' });
  assert.deepEqual(suggestHours({ start: 750, end: 840 }), { a: '12:45', b: '13:30' });
  assert.deepEqual(suggestHours({ start: 725, end: 840 }), { a: '12:30', b: '13:30' });
});

test('suggestHours gives one hour for a short pause and none for a tiny one', () => {
  assert.deepEqual(suggestHours({ start: 720, end: 750 }), { a: '12:15', b: null });
  assert.equal(suggestHours({ start: 720, end: 740 }), null);
  assert.equal(suggestHours(null), null);
});

test('closingSlots uses the next open day: tomorrow with two hours', () => {
  assert.deepEqual(closingSlots(MARTINS, WEDNESDAY), {
    dia: 'amanhã, quinta', horaA: '12:15', horaB: '13:30',
    flags: { duasHoras: true, umaHora: false, semIntervalo: false },
  });
});

test('closingSlots still names the day when that day has no pause', () => {
  const slots = closingSlots(MARTINS, THURSDAY);
  assert.equal(slots.dia, 'amanhã, sexta');
  assert.equal(slots.horaA, '');
  assert.deepEqual(slots.flags, { duasHoras: false, umaHora: false, semIntervalo: true });
});

test('closingSlots skips Sunday from Saturday and leaves everything empty without hours', () => {
  assert.equal(closingSlots(MARTINS, SATURDAY).dia, 'segunda');
  const none = closingSlots([], WEDNESDAY);
  assert.equal(none.dia, '');
  assert.equal(none.flags.semIntervalo, true);
});

/* Branch and platform */

test('detectPlatform finds Fresha, Noona, Buk and Booksy wherever they appear', () => {
  assert.deepEqual(detectPlatform({ maps: { bookingLinks: ['https://www.fresha.com/a/central'] } }), { branch: 'com', platform: 'Fresha', source: 'Google' });
  assert.deepEqual(detectPlatform({ maps: { bookingLinks: [] }, website: { bookingProvider: 'Buk' } }), { branch: 'com', platform: 'Buk', source: 'website' });
  assert.deepEqual(detectPlatform({ maps: { bookingLinks: [] }, instagram: { externalUrl: 'https://noona.app/central' } }), { branch: 'com', platform: 'Noona', source: 'Instagram' });
  assert.equal(detectPlatform({ maps: { bookingLinks: [] }, instagram: { externalUrl: 'https://booksy.com/pt-pt/1' } }).platform, 'Booksy');
});

test('detectPlatform: booking without a known platform is "com", nothing found is "sem"', () => {
  assert.deepEqual(detectPlatform({ maps: { bookingLinks: [] }, website: { hasBooking: true, bookingProvider: null } }), { branch: 'com', platform: null, source: 'website' });
  assert.deepEqual(detectPlatform({ maps: { bookingLinks: [] }, website: { hasBooking: false }, instagram: { externalUrl: 'https://linktr.ee/x' } }), { branch: 'sem', platform: null, source: null });
  assert.equal(detectPlatform(undefined).branch, 'sem');
});

/* Praise */

const business = (over = {}) => ({
  name: 'Central',
  maps: { title: 'Barbearia Central', rating: 4.8, reviewsCount: 230, bookingLinks: [], openingHours: MARTINS },
  reviews: { fetched: 50, ownerReplyRate: 0.1 },
  instagram: null,
  website: null,
  diagnosis: { strengths: [] },
  ...over,
});
const strengths = (...ids) => ({ strengths: ids.map((tagId) => ({ tagId, text: 'x' })) });

test('pickPraise follows the order: rating, reviews, recent reviews, replies, Instagram', () => {
  assert.equal(pickPraise(business({ diagnosis: strengths('reviews-active', 'rating-high') }), WEDNESDAY).text, 'a vossa nota de 4,8 no Google');
  assert.equal(pickPraise(business({ diagnosis: strengths('many-reviews') }), WEDNESDAY).text, 'as 230 reviews que têm no Google');
  assert.equal(pickPraise(business({ diagnosis: strengths('reviews-active') }), WEDNESDAY).text, 'as reviews recentes que vos deixam no Google');
});

test('pickPraise uses owner replies only from 50% up', () => {
  assert.equal(pickPraise(business({ reviews: { fetched: 20, ownerReplyRate: 0.5 } }), WEDNESDAY).text, 'a forma como respondem às reviews no Google');
  assert.equal(pickPraise(business({ reviews: { fetched: 20, ownerReplyRate: 0.45 } }), WEDNESDAY), null);
  assert.equal(pickPraise(business({ reviews: { fetched: 5, ownerReplyRate: 0.9 } }), WEDNESDAY), null, 'too few reviews to judge');
});

test('pickPraise uses Instagram only when the last post is under 30 days old', () => {
  const recent = pickPraise(business({ instagram: { lastPostAt: daysAgo(29), isPrivate: false } }), WEDNESDAY);
  assert.deepEqual(recent, { text: 'o vosso Instagram', source: 'Instagram' });
  assert.equal(pickPraise(business({ instagram: { lastPostAt: daysAgo(31), isPrivate: false } }), WEDNESDAY), null);
});

test('pickPraise never uses "já tem marcação online"', () => {
  assert.equal(pickPraise(business({ diagnosis: strengths('has-booking') }), WEDNESDAY), null);
});

/* Cheat card */

test('buildCard fills the automatic values and marks the branch as "provável"', () => {
  const card = buildCard(business({ diagnosis: strengths('rating-high') }), {}, WEDNESDAY);
  assert.equal(card.barbearia.value, 'Barbearia Central');
  assert.equal(card.nome.value, '');
  assert.equal(card.elogio.value, 'a vossa nota de 4,8 no Google');
  assert.equal(card.ramo.value, 'sem');
  assert.deepEqual(card.ramo.flags, ['provável']);
  assert.equal(card.plataforma.value, 'nenhuma detetada');
  assert.equal(card.intervalo.value, 'Ligar 12:00–14:00');
  assert.ok(Object.values(card).every((field) => field.edited === false));
});

test('buildCard marks values that come from Instagram as "a confirmar"', () => {
  const card = buildCard(business({ instagram: { lastPostAt: daysAgo(3), isPrivate: false, externalUrl: 'https://booksy.com/x' } }), {}, WEDNESDAY);
  assert.deepEqual(card.elogio.flags, ['a confirmar']);
  assert.equal(card.plataforma.value, 'Booksy');
  assert.deepEqual(card.plataforma.flags, ['a confirmar']);
  assert.equal(card.ramo.value, 'com');
});

test('buildCard: what was typed wins, keeps the automatic value for "repor", and drops the flags', () => {
  const card = buildCard(business({ instagram: { lastPostAt: daysAgo(3), isPrivate: false } }), { nome: 'Rui', elogio: 'os vossos cortes', ramo: 'com' }, WEDNESDAY);
  assert.deepEqual(card.nome, { value: 'Rui', auto: '', edited: true, flags: [], known: true });
  assert.equal(card.elogio.auto, 'o vosso Instagram');
  assert.deepEqual(card.elogio.flags, []);
  assert.equal(card.ramo.value, 'com');
  assert.deepEqual(card.ramo.flags, ['provável'], 'the branch is always "provável"');
});

test('templateValues leaves an unknown platform empty so the script highlights it', () => {
  const closing = closingSlots(MARTINS, WEDNESDAY);
  const unknown = templateValues({ card: buildCard(business(), {}, WEDNESDAY), pain: 'perde clientes', closing });
  assert.equal(unknown.plataforma, '');
  assert.equal(unknown.dor, 'perde clientes');
  assert.equal(unknown.dia, 'amanhã, quinta');
  assert.equal(unknown['hora A'], '12:15');
  assert.equal(unknown.hora, '');

  const typed = templateValues({ card: buildCard(business(), { plataforma: 'Fresha' }, WEDNESDAY), closing });
  assert.equal(typed.plataforma, 'Fresha');
});

/* Script resolution */

test('isVisible supports a flag and its negation', () => {
  assert.equal(isVisible(undefined, {}), true);
  assert.equal(isVisible('lembretes', { lembretes: true }), true);
  assert.equal(isVisible('lembretes', { lembretes: false }), false);
  assert.equal(isVisible('!dominioIncluido', { dominioIncluido: false }), true);
  assert.equal(isVisible('!dominioIncluido', { dominioIncluido: true }), false);
  assert.equal(isVisible('lembretes', {}), false, 'an unknown or missing flag is off');
});

test('scriptFlags only switches a setting on when it is exactly true', () => {
  const closing = closingSlots(MARTINS, WEDNESDAY);
  assert.deepEqual(scriptFlags({ lembretes: 'sim', dominioIncluido: true }, closing), {
    lembretes: false, dominioIncluido: true, duasHoras: true, umaHora: false, semIntervalo: false,
  });
  assert.equal(scriptFlags(undefined, closing).lembretes, false);
});

test('stepBlocks picks the branch and hides lines whose flag is off', () => {
  const step = {
    branches: {
      sem: [{ type: 'say', text: 'A' }, { type: 'say', text: 'B', when: 'lembretes' }],
      com: [{ type: 'say', text: 'C' }],
    },
  };
  assert.deepEqual(stepBlocks(step, { branch: 'sem', flags: {} }).map((b) => b.text), ['A']);
  assert.deepEqual(stepBlocks(step, { branch: 'sem', flags: { lembretes: true } }).map((b) => b.text), ['A', 'B']);
  assert.deepEqual(stepBlocks(step, { branch: 'com', flags: {} }).map((b) => b.text), ['C']);
  assert.deepEqual(stepBlocks({ blocks: [{ type: 'say', text: 'D' }] }, { branch: 'com', flags: {} }).map((b) => b.text), ['D']);
});

test('objectionBlocks applies the same flags', () => {
  const objection = { blocks: [{ type: 'say', text: 'incluído', when: 'dominioIncluido' }, { type: 'say', text: 'à parte', when: '!dominioIncluido' }] };
  assert.deepEqual(objectionBlocks(objection, { dominioIncluido: false }).map((b) => b.text), ['à parte']);
  assert.deepEqual(objectionBlocks(objection, { dominioIncluido: true }).map((b) => b.text), ['incluído']);
});
