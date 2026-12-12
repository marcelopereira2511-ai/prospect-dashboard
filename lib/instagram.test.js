import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInstagramHandle, normalizeInstagram } from './instagram.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

test('parseInstagramHandle accepts the usual ways of writing a handle', () => {
  assert.equal(parseInstagramHandle('@Barbearia.Central'), 'barbearia.central');
  assert.equal(parseInstagramHandle('barbearia_central'), 'barbearia_central');
  assert.equal(parseInstagramHandle('instagram.com/central/'), 'central');
  assert.equal(parseInstagramHandle('https://www.instagram.com/central/?hl=pt'), 'central');
});

test('parseInstagramHandle rejects things that are not profiles', () => {
  assert.equal(parseInstagramHandle(''), null);
  assert.equal(parseInstagramHandle(undefined), null);
  assert.equal(parseInstagramHandle('https://instagram.com/p/ABC123/'), null);
  assert.equal(parseInstagramHandle('https://instagram.com/explore/'), null);
  assert.equal(parseInstagramHandle('https://evil.com/instagram.com/central'), null);
  assert.equal(parseInstagramHandle('not a handle!'), null);
  assert.equal(parseInstagramHandle('a'.repeat(31)), null);
});

test('normalizeInstagram summarises followers, activity and age', () => {
  const result = normalizeInstagram(
    {
      username: 'central',
      fullName: 'Central',
      followersCount: 1200,
      followsCount: 300,
      postsCount: 80,
      isBusinessAccount: true,
      biography: 'Barbearia em Braga',
      externalUrl: 'https://booksy.com/central',
      about: { date_joined_as_timestamp: 1_546_300_800 },
      latestPosts: [
        { timestamp: daysAgo(3), likesCount: 40 },
        { timestamp: daysAgo(30), likesCount: 20 },
        { timestamp: daysAgo(200), likesCount: -1 },
      ],
    },
    NOW,
  );
  assert.equal(result.handle, 'central');
  assert.equal(result.followers, 1200);
  assert.equal(result.lastPostAt, daysAgo(3));
  assert.equal(result.postsLast90d, 2);
  assert.equal(result.avgLikes, 30, 'hidden like counts (-1) are ignored');
  assert.equal(result.externalUrl, 'https://booksy.com/central');
  assert.equal(result.joinedAt, '2019-01-01T00:00:00.000Z');
});

test('normalizeInstagram reads timestamps in milliseconds too', () => {
  const result = normalizeInstagram({ username: 'x', about: { date_joined_as_timestamp: 1_546_300_800_000 } }, NOW);
  assert.equal(result.joinedAt, '2019-01-01T00:00:00.000Z');
});

test('normalizeInstagram returns null for missing, error or empty items', () => {
  assert.equal(normalizeInstagram(null, NOW), null);
  assert.equal(normalizeInstagram({}, NOW), null);
  assert.equal(normalizeInstagram({ username: 'x', error: 'not_found' }, NOW), null);
});

test('normalizeInstagram copes with a profile without posts', () => {
  const result = normalizeInstagram({ username: 'x', private: true }, NOW);
  assert.equal(result.isPrivate, true);
  assert.equal(result.lastPostAt, null);
  assert.equal(result.avgLikes, null);
  assert.equal(result.postsLast90d, 0);
});
