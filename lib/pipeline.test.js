import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline, runInstagramStep, initialState } from './pipeline.js';

const NOW = new Date('2026-11-04T12:00:00Z');
const now = () => NOW;

const mapsItems = [
  {
    placeId: 'P1', title: 'Barbearia Central', searchString: 'Barbearia Central', address: 'Rua A 1, Braga',
    reviewsCount: 80, totalScore: 4.8, website: 'https://central.pt', imagesCount: 30,
  },
  { placeId: 'P2', title: 'Outra Barbearia', searchString: 'barbearia', reviewsCount: 200, totalScore: 4.9 },
];
const page = {
  markdown: 'Marcações pelo Booksy. Corte 15€.',
  links: ['https://www.instagram.com/central.barber/', 'https://booksy.com/central'],
  statusCode: 200,
};
const input = { name: 'Barbearia Central', city: 'Braga' };

function makeDeps(over = {}) {
  const calls = { instagram: [], website: [] };
  const deps = {
    runMaps: async () => mapsItems,
    runReviews: async () => [],
    scrapeWebsite: async (url) => {
      calls.website.push(url);
      return page;
    },
    runInstagram: async (handle) => {
      calls.instagram.push(handle);
      return { username: handle, followersCount: 900, latestPosts: [] };
    },
    ...over,
  };
  return { deps, calls };
}

/** Records every snapshot and checks that saves never overlap. */
function makeSaver() {
  const saver = { snapshots: [], running: 0, maxRunning: 0 };
  saver.save = async (snapshot) => {
    saver.running += 1;
    saver.maxRunning = Math.max(saver.maxRunning, saver.running);
    await new Promise((resolve) => setTimeout(resolve, 2));
    saver.snapshots.push(snapshot);
    saver.running -= 1;
  };
  return saver;
}

const run = (over = {}, { deps: depsOver, saver = makeSaver() } = {}) => {
  const { deps, calls } = makeDeps(depsOver);
  return runPipeline({ input, deps, save: saver.save, now, ...over }).then((state) => ({ state, saver, calls }));
};

test('a full search finishes with every step done and finds the Instagram on the website', async () => {
  const { state, calls } = await run();

  assert.equal(state.status, 'done');
  assert.deepEqual(Object.values(state.steps).map((s) => s.status), ['done', 'done', 'done', 'done']);
  assert.equal(state.maps.title, 'Barbearia Central');
  assert.equal(state.competitors.length, 1);
  assert.equal(state.website.bookingProvider, 'Booksy');
  assert.deepEqual(calls.instagram, ['central.barber']);
  assert.equal(state.instagram.handle, 'central.barber');
  assert.ok(state.diagnosis.tags.some((t) => t.id === 'has-booking'));
});

test('snapshots are saved in order and never concurrently', async () => {
  const { saver } = await run();
  assert.ok(saver.snapshots.length >= 6);
  assert.equal(saver.maxRunning, 1);
  assert.equal(saver.snapshots.at(-1).status, 'done');
  assert.equal(saver.snapshots[0].status, 'running');
});

test('the website URL gets a protocol before it is sent to the scraper', async () => {
  const items = [{ ...mapsItems[0], website: 'central.pt' }];
  const { calls } = await run({}, { deps: { runMaps: async () => items } });
  assert.deepEqual(calls.website, ['https://central.pt']);
});

test('no matching place fails the whole search with a helpful message', async () => {
  const { state } = await run({}, { deps: { runMaps: async () => [] } });
  assert.equal(state.status, 'failed');
  assert.match(state.error, /Barbearia Central/);
  assert.match(state.error, /Braga/);
  assert.equal(state.steps.maps.status, 'failed');
});

test('a failing Google Maps run fails the search with the service message', async () => {
  const { state } = await run({}, { deps: { runMaps: async () => { throw new Error('Sem crédito no Apify.'); } } });
  assert.equal(state.status, 'failed');
  assert.equal(state.error, 'Sem crédito no Apify.');
});

test('a failing reviews step does not fail the search', async () => {
  const { state } = await run({}, { deps: { runReviews: async () => { throw new Error('Apify em baixo.'); } } });
  assert.equal(state.status, 'done');
  assert.deepEqual(state.steps.reviews, { status: 'failed', error: 'Apify em baixo.' });
  assert.equal(state.reviews, null);
  assert.equal(state.steps.website.status, 'done');
});

test('reviews can be turned off', async () => {
  const { state } = await run({ reviewsLimit: 0 });
  assert.equal(state.steps.reviews.status, 'skipped');
});

test('without a scraper key the website step is skipped but the search still completes', async () => {
  const { state } = await run({}, { deps: { scrapeWebsite: undefined } });
  assert.equal(state.status, 'done');
  assert.equal(state.steps.website.status, 'skipped');
  assert.equal(state.website.kind, 'own');
  assert.equal(state.instagramMissing, true, 'no page means no Instagram link to follow');
});

test('a page that cannot be opened is reported as an unreachable website, not as a failed step', async () => {
  const unreachable = Object.assign(new Error('boom'), { pageUnreachable: true });
  const { state } = await run({}, { deps: { scrapeWebsite: async () => { throw unreachable; } } });
  assert.equal(state.steps.website.status, 'done');
  assert.equal(state.website.reachable, false);
  assert.ok(state.diagnosis.tags.some((t) => t.id === 'website-down'));
});

test('a service problem while scraping fails only the website step', async () => {
  const { state } = await run({}, { deps: { scrapeWebsite: async () => { throw new Error('Sem créditos no Firecrawl.'); } } });
  assert.equal(state.steps.website.status, 'failed');
  assert.equal(state.steps.website.error, 'Sem créditos no Firecrawl.');
  assert.equal(state.status, 'done');
});

test('no website means no scraping and no Instagram discovery', async () => {
  const items = [{ ...mapsItems[0], website: undefined }];
  const { state, calls } = await run({}, { deps: { runMaps: async () => items } });
  assert.equal(state.steps.website.status, 'skipped');
  assert.equal(state.website.kind, 'none');
  assert.deepEqual(calls.website, []);
  assert.equal(state.instagramMissing, true);
  assert.ok(state.diagnosis.tags.some((t) => t.id === 'no-website'));
});

test('a social-only website still reveals the Instagram handle', async () => {
  const items = [{ ...mapsItems[0], website: 'https://www.instagram.com/central.barber/' }];
  const { state, calls } = await run({}, { deps: { runMaps: async () => items } });
  assert.equal(state.website.kind, 'social');
  assert.deepEqual(calls.instagram, ['central.barber']);
});

test('a handle typed by hand wins over the one found on the website', async () => {
  const { state, calls } = await run({ input: { ...input, instagram: '@minha.barbearia' } });
  assert.deepEqual(calls.instagram, ['minha.barbearia']);
  assert.equal(state.instagram.handle, 'minha.barbearia');
});

test('an Instagram profile that does not exist fails only that step', async () => {
  const { state } = await run({}, { deps: { runInstagram: async () => null } });
  assert.equal(state.status, 'done');
  assert.equal(state.steps.instagram.status, 'failed');
  assert.match(state.steps.instagram.error, /@central\.barber/);
});

test('runInstagramStep updates an existing search', async () => {
  const saver = makeSaver();
  const { deps, calls } = makeDeps();
  const state = await runInstagramStep({
    state: { ...initialState(), status: 'done', maps: { title: 'X', reviewsCount: 10, bookingLinks: [], rating: null } },
    handle: 'https://instagram.com/Central.Barber',
    deps,
    save: saver.save,
    now,
  });
  assert.deepEqual(calls.instagram, ['central.barber']);
  assert.equal(state.instagram.handle, 'central.barber');
  assert.equal(state.status, 'done');
  assert.equal(saver.snapshots.at(-1).steps.instagram.status, 'done');
});

test('a failing save is reported and does not stop the search', async () => {
  const errors = [];
  const { deps } = makeDeps();
  const state = await runPipeline({
    input, deps, now,
    save: async () => { throw new Error('db em baixo'); },
    onSaveError: (error) => errors.push(error.message),
  });
  assert.equal(state.status, 'done');
  assert.ok(errors.length > 0);
  assert.equal(errors[0], 'db em baixo');
});

test('a place found by an area search skips Google Maps and uses the area as competitors', async () => {
  let mapsRuns = 0;
  const area = [
    { ...mapsItems[0], searchString: 'barber shop' },
    { placeId: 'P3', title: 'Vizinha', searchString: 'barber shop', reviewsCount: 50, totalScore: 4.5 },
  ];
  const { state } = await run(
    { input: { name: 'Barbearia Central', city: 'Braga', known: { item: area[0], competitorItems: area } } },
    { deps: { runMaps: async () => { mapsRuns += 1; return []; } } },
  );
  assert.equal(mapsRuns, 0);
  assert.equal(state.status, 'done');
  assert.equal(state.maps.placeId, 'P1');
  assert.equal(state.maps.matchConfidence, 'high');
  assert.deepEqual(state.competitors.map((c) => c.placeId), ['P3']);
  assert.equal(state.steps.website.status, 'done', 'the rest of the research runs as usual');
});
