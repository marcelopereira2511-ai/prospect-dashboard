import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDiagnosis } from './diagnosis.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const maps = (over = {}) => ({
  title: 'Central', rating: 4.8, reviewsCount: 200, unclaimed: false, permanentlyClosed: false,
  imagesCount: 50, bookingLinks: [], ...over,
});
const site = (over = {}) => ({
  kind: 'own', url: 'https://central.pt', statusCode: 200, reachable: true, https: true,
  bookingProvider: null, hasBooking: false, hasPrices: true, hasWhatsapp: false, ...over,
});
const ig = (over = {}) => ({
  handle: 'central', followers: 1500, lastPostAt: daysAgo(5), postsLast90d: 10,
  externalUrl: 'https://linktr.ee/central', isPrivate: false, joinedAt: null, ...over,
});
const reviews = (over = {}) => ({
  fetched: 50, complete: false, lastReviewAt: daysAgo(3), firstReviewAt: daysAgo(100),
  recent90d: 12, ownerReplyRate: 0.7, lowStarUnanswered: 0, ...over,
});

const ids = (diagnosis) => diagnosis.tags.map((t) => t.id);
const diagnose = (data) => buildDiagnosis(data, NOW);

test('a struggling barbershop gets the booking story first', () => {
  const result = diagnose({
    maps: maps({ rating: 4.1, reviewsCount: 12, unclaimed: true }),
    website: site({ kind: 'none', url: null, statusCode: null, reachable: null }),
    instagram: ig({ lastPostAt: daysAgo(120), externalUrl: null }),
    reviews: reviews({ ownerReplyRate: 0.05, lowStarUnanswered: 3, lastReviewAt: daysAgo(300) }),
  });
  assert.deepEqual(ids(result).sort(), [
    'few-reviews', 'instagram-stale', 'no-booking', 'no-link-in-bio', 'no-website',
    'owner-silent', 'rating-low', 'reviews-stale', 'unanswered-low-stars', 'unclaimed',
  ].sort());
  assert.equal(result.points[0].tagId, 'no-booking');
  assert.ok(result.points.length <= 6);
  assert.ok(result.points.every((p) => p.observation && p.question));
});

test('a strong barbershop gets strengths and no weak points', () => {
  const result = diagnose({
    maps: maps(),
    website: site({ hasBooking: true, bookingProvider: 'Booksy' }),
    instagram: ig(),
    reviews: reviews(),
  });
  assert.equal(result.points.length, 0);
  assert.deepEqual(
    result.strengths.map((s) => s.tagId).sort(),
    ['has-booking', 'instagram-active', 'many-reviews', 'owner-replies', 'rating-high', 'reviews-active'].sort(),
  );
});

test('booking found on the Instagram link counts as having booking', () => {
  const result = diagnose({ maps: maps(), website: null, instagram: ig({ externalUrl: 'https://booksy.com/central' }) });
  assert.ok(ids(result).includes('has-booking'));
  assert.ok(!ids(result).includes('no-booking'));
});

test('missing booking is only a weak claim when at least two sources were checked', () => {
  const googleOnly = diagnose({ maps: maps(), website: null, instagram: null });
  assert.equal(googleOnly.tags.find((t) => t.id === 'no-booking').tone, 'info');
  assert.equal(googleOnly.points.length, 0);

  const withInstagram = diagnose({ maps: maps(), website: null, instagram: ig() });
  assert.equal(withInstagram.tags.find((t) => t.id === 'no-booking').tone, 'weak');
});

test('website rules: social-only page, site that does not open, and no prices', () => {
  assert.ok(ids(diagnose({ maps: maps(), website: site({ kind: 'social', url: 'https://facebook.com/c' }) })).includes('social-only-website'));
  assert.ok(ids(diagnose({ maps: maps(), website: site({ reachable: false, statusCode: 404 }) })).includes('website-down'));
  const noPrices = diagnose({ maps: maps(), website: site({ hasPrices: false }) });
  assert.equal(noPrices.tags.find((t) => t.id === 'website-no-prices').tone, 'info');
});

test('a site that was not scraped produces no content-based tags', () => {
  const result = diagnose({ maps: maps(), website: site({ statusCode: null, reachable: null, hasPrices: false }) });
  assert.ok(!ids(result).includes('website-no-prices'));
  assert.ok(!ids(result).includes('website-down'));
});

test('few reviews compares against the neighbourhood median', () => {
  const competitors = [{ reviewsCount: 200 }, { reviewsCount: 300 }, { reviewsCount: 400 }];
  const result = diagnose({ maps: maps({ reviewsCount: 60 }), competitors });
  const point = result.points.find((p) => p.tagId === 'few-reviews');
  assert.match(point.observation, /mediana é 300/);
  assert.equal(result.competitors.medianReviews, 300);
});

test('owner reply rules need enough reviews to be meaningful', () => {
  const result = diagnose({ maps: maps(), reviews: reviews({ fetched: 4, ownerReplyRate: 0, lowStarUnanswered: 4 }) });
  assert.ok(!ids(result).includes('owner-silent'));
  assert.ok(!ids(result).includes('unanswered-low-stars'));
});

test('instagram: not found is only mentioned when the search really failed to find it', () => {
  assert.ok(!ids(diagnose({ maps: maps() })).includes('no-instagram'));
  assert.ok(ids(diagnose({ maps: maps(), instagramMissing: true })).includes('no-instagram'));
});

test('a private Instagram profile is reported without judging its posts', () => {
  const result = diagnose({ maps: maps(), instagram: ig({ isPrivate: true, lastPostAt: null, externalUrl: null }) });
  assert.ok(ids(result).includes('instagram-private'));
  assert.ok(!ids(result).includes('instagram-stale'));
  assert.ok(!ids(result).includes('no-link-in-bio'));
});

test('a permanently closed business is flagged first', () => {
  const result = diagnose({ maps: maps({ permanentlyClosed: true }) });
  assert.equal(result.points[0].tagId, 'closed');
});

test('age uses the earliest reliable source, and ignores a partial review history', () => {
  const both = diagnose({
    maps: maps(),
    reviews: reviews({ complete: true, firstReviewAt: '2021-03-01T00:00:00.000Z' }),
    instagram: ig({ joinedAt: '2019-05-01T00:00:00.000Z' }),
  });
  assert.equal(both.age.label, 'Atividade online desde 2019 (conta de Instagram criada)');

  const partial = diagnose({ maps: maps(), reviews: reviews({ complete: false, firstReviewAt: '2021-03-01T00:00:00.000Z' }) });
  assert.equal(partial.age, null);
});

test('without a Google place there is nothing to diagnose', () => {
  const result = diagnose({ maps: null });
  assert.deepEqual(result.tags, []);
  assert.deepEqual(result.points, []);
  assert.deepEqual(diagnose(undefined).tags, []);
});

test('"Muitas reviews" never shows when the neighbourhood median is higher', () => {
  const competitors = [{ reviewsCount: 150 }, { reviewsCount: 209 }, { reviewsCount: 400 }];
  const below = diagnose({ maps: maps({ reviewsCount: 153 }), competitors });
  assert.ok(!ids(below).includes('many-reviews'), '153 reviews with a median of 209');
  assert.ok(!ids(below).includes('few-reviews'), 'and it is not "few" either');

  const above = diagnose({ maps: maps({ reviewsCount: 250 }), competitors });
  assert.ok(ids(above).includes('many-reviews'), '250 reviews with a median of 209');
});

test('"Muitas reviews" keeps the 150 threshold when there is no neighbourhood data', () => {
  assert.ok(ids(diagnose({ maps: maps({ reviewsCount: 153 }) })).includes('many-reviews'));
  assert.ok(!ids(diagnose({ maps: maps({ reviewsCount: 140 }) })).includes('many-reviews'));
});
