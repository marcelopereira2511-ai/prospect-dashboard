import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocation,
  buildMapsInput,
  nameSimilarity,
  pickTarget,
  normalizePlace,
  normalizeCompetitors,
  summarizeCompetitors,
} from './maps.js';

const place = (over = {}) => ({
  placeId: 'ChIJ-1',
  title: 'Barbearia Central',
  searchString: 'Barbearia Central',
  address: 'Rua A 1, Braga',
  reviewsCount: 100,
  totalScore: 4.8,
  ...over,
});

test('buildLocation appends the default country unless the city already has a comma', () => {
  assert.equal(buildLocation(' Braga '), 'Braga, Portugal');
  assert.equal(buildLocation('Porto, Portugal'), 'Porto, Portugal');
});

test('buildMapsInput searches the name and the competitors in one run', () => {
  const input = buildMapsInput({ name: ' Barbearia Central ', city: 'Braga' });
  assert.deepEqual(input.searchStringsArray, ['Barbearia Central', 'barbearia']);
  assert.equal(input.locationQuery, 'Braga, Portugal');
  assert.equal(input.language, 'pt-PT');
});

test('nameSimilarity ignores accents, case and generic words', () => {
  assert.equal(nameSimilarity('Barbearia São João', 'barbearia sao joao'), 1);
  assert.equal(nameSimilarity('Barbearia Central', 'Salão Bela Vista'), 0);
  assert.ok(nameSimilarity('Barbearia Central', 'Barbearia Central do Porto') > 0.8);
});

test('pickTarget chooses the closest title among the searched-by-name results', () => {
  const items = [
    place({ placeId: 'a', title: 'Barbearia Central Norte', reviewsCount: 10 }),
    place({ placeId: 'b', title: 'Barbearia Central' }),
    place({ placeId: 'c', title: 'Outra Barbearia', searchString: 'barbearia' }),
  ];
  const result = pickTarget(items, 'Barbearia Central');
  assert.equal(result.item.placeId, 'b');
  assert.equal(result.confidence, 'high');
  assert.equal(result.candidates.length, 2, 'competitor results are not candidates');
});

test('pickTarget flags a weak match and skips ads', () => {
  const weak = pickTarget([place({ title: 'Salão Bela Vista' })], 'Barbearia Central');
  assert.equal(weak.confidence, 'low');
  assert.equal(pickTarget([place({ isAdvertisement: true })], 'Barbearia Central'), null);
});

test('pickTarget returns null when nothing matches the search', () => {
  assert.equal(pickTarget([], 'Barbearia Central'), null);
  assert.equal(pickTarget(undefined, 'Barbearia Central'), null);
});

test('normalizePlace keeps the useful fields and tolerates missing ones', () => {
  const result = normalizePlace(
    place({
      phone: '+351 253 000 000',
      website: 'https://central.pt',
      claimThisBusiness: true,
      imagesCount: 12,
      reviewsDistribution: { fiveStar: 90, fourStar: 5, threeStar: 3, twoStar: 1, oneStar: 1 },
      bookingLinks: ['https://booksy.com/x', { url: 'https://fresha.com/y' }, null],
    }),
  );
  assert.equal(result.title, 'Barbearia Central');
  assert.equal(result.unclaimed, true);
  assert.deepEqual(result.distribution, { 5: 90, 4: 5, 3: 3, 2: 1, 1: 1 });
  assert.deepEqual(result.bookingLinks, ['https://booksy.com/x', 'https://fresha.com/y']);

  const bare = normalizePlace({ placeId: 'x' });
  assert.equal(bare.rating, null);
  assert.equal(bare.reviewsCount, 0);
  assert.equal(bare.unclaimed, false);
  assert.deepEqual(bare.bookingLinks, []);
});

test('normalizeCompetitors excludes the target and orders by reviews', () => {
  const items = [
    place({ placeId: 'self', searchString: 'barbearia', reviewsCount: 999 }),
    place({ placeId: 'x', title: 'X', searchString: 'barbearia', reviewsCount: 20 }),
    place({ placeId: 'y', title: 'Y', searchString: 'Barbearia', reviewsCount: 80, website: 'https://y.pt' }),
    place({ placeId: 'z', title: 'Z', searchString: 'Barbearia Central' }),
  ];
  const result = normalizeCompetitors(items, 'self');
  assert.deepEqual(result.map((c) => c.placeId), ['y', 'x']);
  assert.equal(result[0].hasWebsite, true);
});

test('summarizeCompetitors computes the median and the average', () => {
  const summary = summarizeCompetitors([
    { reviewsCount: 10, rating: 4.0, hasWebsite: true },
    { reviewsCount: 50, rating: 5.0, hasWebsite: false },
    { reviewsCount: 90, rating: null, hasWebsite: true },
  ]);
  assert.deepEqual(summary, { count: 3, medianReviews: 50, avgRating: 4.5, withWebsite: 2 });
  assert.equal(summarizeCompetitors([]), null);
});

test('normalizeCompetitors can take every result of an area search, whatever the term', () => {
  const items = [place({ placeId: 'self', searchString: 'barber shop' }), place({ placeId: 'x', searchString: 'barber shop' })];
  assert.deepEqual(normalizeCompetitors(items, 'self'), []);
  assert.deepEqual(normalizeCompetitors(items, 'self', { anySearch: true }).map((c) => c.placeId), ['x']);
});
