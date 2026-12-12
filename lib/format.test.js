import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatClock, relativeDays, formatRating, formatCount, formatPercent, plural } from '../public/format.js';

const NOW = Date.parse('2026-11-04T12:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86_400_000).toISOString();

test('formatClock pads minutes and seconds and never goes negative', () => {
  assert.equal(formatClock(75), '01:15');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(-4), '00:00');
  assert.equal(formatClock(3599.9), '59:59');
});

test('relativeDays describes how long ago something happened', () => {
  assert.equal(relativeDays(daysAgo(0), NOW), 'hoje');
  assert.equal(relativeDays(daysAgo(1), NOW), 'ontem');
  assert.equal(relativeDays(daysAgo(5), NOW), 'há 5 dias');
  assert.equal(relativeDays(daysAgo(30), NOW), 'há 1 mês');
  assert.equal(relativeDays(daysAgo(95), NOW), 'há 3 meses');
  assert.equal(relativeDays(daysAgo(400), NOW), 'há 1 ano');
  assert.equal(relativeDays(daysAgo(800), NOW), 'há 2 anos');
});

test('relativeDays handles missing and future dates', () => {
  assert.equal(relativeDays(null, NOW), '—');
  assert.equal(relativeDays('not a date', NOW), '—');
  assert.equal(relativeDays(daysAgo(-3), NOW), 'hoje');
});

test('formatRating uses a decimal comma and a dash for no rating', () => {
  assert.equal(formatRating(4.6), '4,6');
  assert.equal(formatRating(5), '5,0');
  assert.equal(formatRating(null), '—');
});

test('formatCount and formatPercent tolerate missing values', () => {
  assert.equal(formatCount(64), '64');
  assert.equal(formatCount(null), '—');
  assert.equal(formatPercent(0.456), '46%');
  assert.equal(formatPercent(undefined), '—');
});

test('plural picks the singular only for exactly one', () => {
  assert.equal(plural(1, 'oportunidade'), '1 oportunidade');
  assert.equal(plural(0, 'oportunidade'), '0 oportunidades');
  assert.equal(plural(2, 'mês', 'meses'), '2 meses');
});
