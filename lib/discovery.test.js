import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDiscoveryRequest, parseCreateRequest, buildDiscoveryInput, scorePlace, rankDiscovery, cleanItems, POINTS,
} from './discovery.js';
import { normalizePlace } from './maps.js';

const item = (over = {}) => ({
  placeId: `ChIJ-${over.title ?? 'x'}`,
  title: 'x',
  searchString: 'barbearia',
  reviewsCount: 100,
  totalScore: 4.8,
  imagesCount: 40,
  website: 'https://barbearia.pt',
  claimThisBusiness: false,
  ...over,
});
const score = (over, context) => scorePlace(normalizePlace(item(over)), context);
const labels = (result) => result.reasons.map((r) => r.label);

/* Requests */

test('parseDiscoveryRequest uses "barbearia" and 20 results by default', () => {
  assert.deepEqual(parseDiscoveryRequest({ city: ' Coimbra ' }), { ok: true, value: { city: 'Coimbra', term: 'barbearia', limit: 20 } });
  assert.deepEqual(parseDiscoveryRequest({ city: 'Braga', term: 'barber shop', limit: 50 }).value, { city: 'Braga', term: 'barber shop', limit: 50 });
});

test('parseDiscoveryRequest rejects a missing city, odd sizes and control characters', () => {
  assert.equal(parseDiscoveryRequest({}).ok, false);
  assert.equal(parseDiscoveryRequest({ city: 'Braga', limit: 15 }).ok, false);
  assert.equal(parseDiscoveryRequest({ city: 'Braga', limit: 500 }).ok, false);
  assert.equal(parseDiscoveryRequest({ city: 'Bra\u0000ga' }).ok, false);
  assert.equal(parseDiscoveryRequest({ city: 'Braga', term: 'x'.repeat(61) }).ok, false);
});

test('parseCreateRequest accepts up to 20 place ids, without repeats', () => {
  assert.deepEqual(parseCreateRequest({ placeIds: ['ChIJabc123', 'ChIJabc123', 'ChIJdef456'] }).value, { placeIds: ['ChIJabc123', 'ChIJdef456'] });
  assert.equal(parseCreateRequest({ placeIds: [] }).ok, false);
  assert.equal(parseCreateRequest({ placeIds: Array.from({ length: 21 }, (_, i) => `ChIJplace${i}`) }).ok, false);
  assert.equal(parseCreateRequest({ placeIds: ['../etc/passwd'] }).ok, false);
  assert.equal(parseCreateRequest(null).ok, false);
});

test('buildDiscoveryInput is one Google Maps search for the area', () => {
  assert.deepEqual(buildDiscoveryInput({ city: 'Coimbra', term: 'barbearia', limit: 20 }), {
    searchStringsArray: ['barbearia'], locationQuery: 'Coimbra, Portugal', maxCrawledPlacesPerSearch: 20, language: 'pt-PT',
  });
});

/* Score */

test('a well-served barbershop scores 0', () => {
  assert.deepEqual(score({}, { medianReviews: 100 }), { score: 0, closed: false, reasons: [] });
});

test('each signal adds its points and its reason', () => {
  const result = score({ website: undefined, claimThisBusiness: true, reviewsCount: 12, imagesCount: 3, totalScore: 4.1 }, { medianReviews: 100 });
  assert.equal(result.score, POINTS.noWebsite + POINTS.unclaimed + POINTS.fewReviews + POINTS.fewPhotos + POINTS.lowRating);
  assert.deepEqual(labels(result), ['Sem website', 'Perfil por reclamar', 'Poucas reviews (12)', 'Poucas fotos (3)', 'Nota 4,1']);
  assert.ok(result.reasons.every((r) => r.tone === 'weak'));
});

test('a round rating is shown with one decimal', () => {
  assert.ok(labels(score({ totalScore: 4 }, { medianReviews: 100 })).includes('Nota 4,0'));
});

test('a social-only website and few reviews relative to the area also count', () => {
  const result = score({ website: 'https://facebook.com/x', reviewsCount: 60 }, { medianReviews: 200 });
  assert.deepEqual(labels(result), ['Só página social', 'Poucas reviews (60)']);
});

test('booking on Google lowers the score, never below zero', () => {
  const served = score({ bookingLinks: ['https://booksy.com/x'] }, { medianReviews: 100 });
  assert.equal(served.score, 0);
  assert.deepEqual(served.reasons, [{ label: 'Já tem marcação no Google', tone: 'good' }]);
  const mixed = score({ website: undefined, bookingLinks: ['https://booksy.com/x'] }, { medianReviews: 100 });
  assert.equal(mixed.score, POINTS.noWebsite + POINTS.hasBooking);
});

test('a closed barbershop has no score', () => {
  assert.deepEqual(score({ permanentlyClosed: true }), { score: null, closed: true, reasons: [{ label: 'Encerrada no Google', tone: 'info' }] });
  assert.ok(labels(score({ temporarilyClosed: true }, { medianReviews: 100 })).includes('Fechada temporariamente'));
});

/* Ranking */

test('rankDiscovery puts the best leads first and closed ones last', () => {
  const results = rankDiscovery([
    item({ title: 'Servida', reviewsCount: 300 }),
    item({ title: 'Fechada', permanentlyClosed: true, website: undefined }),
    item({ title: 'Lead', website: undefined, claimThisBusiness: true, reviewsCount: 10 }),
    item({ title: 'Meio', website: undefined, reviewsCount: 150 }),
  ]);
  assert.deepEqual(results.map((r) => r.title), ['Lead', 'Meio', 'Servida', 'Fechada']);
  assert.equal(results[0].websiteKind, 'none');
});

test('rankDiscovery drops ads and repeats and flags places that already have a sheet', () => {
  const results = rankDiscovery(
    [item({ title: 'A' }), item({ title: 'A' }), item({ title: 'Anúncio', isAdvertisement: true }), { title: 'sem id' }],
    { existing: new Map([['ChIJ-A', 'business-1']]) },
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].existingBusinessId, 'business-1');
});

test('rankDiscovery handles an empty search', () => {
  assert.deepEqual(rankDiscovery([]), []);
  assert.deepEqual(rankDiscovery(undefined), []);
  assert.deepEqual(cleanItems(undefined), []);
});
