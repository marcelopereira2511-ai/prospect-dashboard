import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeps, reviewsLimitFrom } from './services.js';

function stubFetch(t, handler) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const call = { url: String(url), body: options.body ? JSON.parse(options.body) : undefined };
    calls.push(call);
    return handler(call);
  });
  return calls;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const quiet = (t) => t.mock.method(console, 'error', () => {});

test('only the steps with a configured key are available', () => {
  assert.deepEqual(Object.keys(createDeps({})), []);
  assert.deepEqual(Object.keys(createDeps({ FIRECRAWL_API_KEY: 'k' })), ['scrapeWebsite']);
  assert.deepEqual(Object.keys(createDeps({ APIFY_TOKEN: 't' })).sort(), ['runInstagram', 'runMaps', 'runReviews']);
  assert.deepEqual(Object.keys(createDeps({ APIFY_TOKEN: '  ' })), []);
});

test('runMaps calls the Google Maps actor', async (t) => {
  const calls = stubFetch(t, () => json([{ placeId: 'P' }], 201));
  const items = await createDeps({ APIFY_TOKEN: 't' }).runMaps({ searchStringsArray: ['x'] });
  assert.deepEqual(items, [{ placeId: 'P' }]);
  assert.match(calls[0].url, /acts\/compass~crawler-google-places\//);
});

test('runReviews asks for newest Google reviews without personal data', async (t) => {
  const calls = stubFetch(t, () => json([], 201));
  await createDeps({ APIFY_TOKEN: 't' }).runReviews({ placeId: 'ChIJ1', limit: 40 });
  assert.match(calls[0].url, /acts\/compass~Google-Maps-Reviews-Scraper\//);
  assert.deepEqual(calls[0].body, {
    placeIds: ['ChIJ1'], maxReviews: 40, reviewsSort: 'newest', language: 'pt-PT', reviewsOrigin: 'google', personalData: false,
  });
});

test('runInstagram asks for the about section and returns the first item', async (t) => {
  const calls = stubFetch(t, () => json([{ username: 'a' }, { username: 'b' }], 201));
  const profile = await createDeps({ APIFY_TOKEN: 't' }).runInstagram('central');
  assert.equal(profile.username, 'a');
  assert.match(calls[0].url, /acts\/apify~instagram-profile-scraper\//);
  assert.deepEqual(calls[0].body, { usernames: ['central'], includeAboutSection: true });
});

test('runInstagram retries without the about section when Apify refuses it', async (t) => {
  const calls = stubFetch(t, (call) =>
    call.body.includeAboutSection ? new Response('not allowed', { status: 403 }) : json([{ username: 'a' }], 201),
  );
  const profile = await createDeps({ APIFY_TOKEN: 't' }).runInstagram('central');
  assert.equal(profile.username, 'a');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, { usernames: ['central'] });
});

test('runInstagram does not retry when the account has no credit', async (t) => {
  quiet(t);
  const calls = stubFetch(t, () => new Response('no credit', { status: 402 }));
  await assert.rejects(() => createDeps({ APIFY_TOKEN: 't' }).runInstagram('central'), /crédito/);
  assert.equal(calls.length, 1);
});

test('errors become advice for the user and keep the page-unreachable flag', async (t) => {
  quiet(t);
  stubFetch(t, () => json({ success: false, error: 'ERR_NAME_NOT_RESOLVED' }, 500));
  await assert.rejects(
    () => createDeps({ FIRECRAWL_API_KEY: 'k' }).scrapeWebsite('https://nao-existe.pt'),
    (error) => error.pageUnreachable === true && /500/.test(error.message) && !/ERR_NAME/.test(error.message),
  );

  stubFetch(t, () => json({ success: false, error: 'bad key' }, 401));
  await assert.rejects(
    () => createDeps({ FIRECRAWL_API_KEY: 'k' }).scrapeWebsite('https://x.pt'),
    (error) => error.pageUnreachable === false && /FIRECRAWL_API_KEY/.test(error.message),
  );
});

test('reviewsLimitFrom reads the env with a safe default', () => {
  assert.equal(reviewsLimitFrom({}), 50);
  assert.equal(reviewsLimitFrom({ REVIEWS_LIMIT: '20' }), 20);
  assert.equal(reviewsLimitFrom({ REVIEWS_LIMIT: '0' }), 0);
  assert.equal(reviewsLimitFrom({ REVIEWS_LIMIT: '-3' }), 50);
  assert.equal(reviewsLimitFrom({ REVIEWS_LIMIT: 'abc' }), 50);
});
