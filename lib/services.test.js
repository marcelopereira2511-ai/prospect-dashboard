import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runActor, ApifyError, explainApifyError } from './apify.js';
import { scrapePage, FirecrawlError, explainFirecrawlError } from './firecrawl.js';

function stubFetch(t, response) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return response;
  });
  return calls;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('runActor posts the input to the sync endpoint with the token in a header', async (t) => {
  const calls = stubFetch(t, json([{ title: 'x' }], 201));

  const items = await runActor('compass/crawler-google-places', { a: 1 }, { token: 'tok', timeoutSec: 60 });

  assert.deepEqual(items, [{ title: 'x' }]);
  assert.equal(calls[0].url, 'https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items?timeout=60');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.ok(!calls[0].url.includes('tok'), 'the token must not be in the URL');
  assert.deepEqual(JSON.parse(calls[0].options.body), { a: 1 });
});

test('runActor throws an ApifyError with the status on failure', async (t) => {
  stubFetch(t, new Response('Insufficient usage', { status: 402 }));
  await assert.rejects(
    () => runActor('a/b', {}, { token: 't' }),
    (error) => error instanceof ApifyError && error.status === 402,
  );
});

test('runActor returns an empty list when the response is not a list', async (t) => {
  stubFetch(t, json({ unexpected: true }, 201));
  assert.deepEqual(await runActor('a/b', {}, { token: 't' }), []);
});

test('explainApifyError gives advice without leaking the raw response', () => {
  assert.match(explainApifyError(new ApifyError(401, 'secret detail')), /APIFY_TOKEN/);
  assert.match(explainApifyError(new ApifyError(402, '')), /crédito/);
  assert.match(explainApifyError(new ApifyError(408, '')), /demorou/);
  assert.match(explainApifyError(new ApifyError(429, '')), /Demasiados/);
  assert.match(explainApifyError(new ApifyError(500, 'secret detail')), /500/);
  assert.doesNotMatch(explainApifyError(new ApifyError(500, 'secret detail')), /secret/);
  assert.match(explainApifyError(new DOMException('x', 'TimeoutError')), /demorou/);
  assert.match(explainApifyError(new TypeError('fetch failed')), /contactar/);
});

test('scrapePage asks for markdown and links, including header and footer', async (t) => {
  const calls = stubFetch(t, json({ success: true, data: { markdown: '# Olá', links: ['https://a.pt'], metadata: { statusCode: 200 } } }));

  const page = await scrapePage('https://central.pt', { apiKey: 'fc-key' });

  assert.deepEqual(page, { markdown: '# Olá', links: ['https://a.pt'], statusCode: 200 });
  assert.equal(calls[0].url, 'https://api.firecrawl.dev/v2/scrape');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer fc-key');
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.formats, ['markdown', 'links']);
  assert.equal(body.onlyMainContent, false);
});

test('scrapePage fills in defaults for missing fields', async (t) => {
  stubFetch(t, json({ success: true, data: {} }));
  assert.deepEqual(await scrapePage('https://x.pt', { apiKey: 'k' }), { markdown: '', links: [], statusCode: null });
});

test('FirecrawlError tells account problems apart from unreachable pages', async (t) => {
  assert.equal(new FirecrawlError(401, '').pageUnreachable, false);
  assert.equal(new FirecrawlError(402, '').pageUnreachable, false);
  assert.equal(new FirecrawlError(429, '').pageUnreachable, false);
  assert.equal(new FirecrawlError(500, '').pageUnreachable, true);

  stubFetch(t, json({ success: false, error: 'ERR_NAME_NOT_RESOLVED' }, 500));
  await assert.rejects(
    () => scrapePage('https://nao-existe.pt', { apiKey: 'k' }),
    (error) => error instanceof FirecrawlError && error.pageUnreachable === true,
  );
});

test('scrapePage treats success:false on a 200 as an unreachable page', async (t) => {
  stubFetch(t, json({ success: false, error: 'blocked' }, 200));
  await assert.rejects(() => scrapePage('https://x.pt', { apiKey: 'k' }), (error) => error.pageUnreachable === true);
});

test('explainFirecrawlError gives advice without leaking the raw response', () => {
  assert.match(explainFirecrawlError(new FirecrawlError(401, 'secret')), /FIRECRAWL_API_KEY/);
  assert.match(explainFirecrawlError(new FirecrawlError(402, '')), /créditos/);
  assert.match(explainFirecrawlError(new FirecrawlError(500, 'secret')), /500/);
  assert.doesNotMatch(explainFirecrawlError(new FirecrawlError(500, 'secret')), /secret/);
  assert.match(explainFirecrawlError(new TypeError('fetch failed')), /contactar/);
});
