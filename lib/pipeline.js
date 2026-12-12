// Runs the research steps for one barbershop and saves a snapshot after every step.
// All network access comes in through `deps`, so the whole flow can be tested with fakes.
import { buildMapsInput, pickTarget, normalizePlace, normalizeCompetitors } from './maps.js';
import { summarizeReviews } from './reviews.js';
import { analyzeWebsite, classifyWebsiteUrl } from './website.js';
import { parseInstagramHandle, normalizeInstagram } from './instagram.js';
import { buildDiagnosis } from './diagnosis.js';

const DEFAULT_REVIEWS_LIMIT = 50;

const logSaveError = (error) => console.error('Falha a guardar a ficha:', error.message);
const withProtocol = (url) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);

/** The state of a search that has just been created. */
export function initialState() {
  return {
    status: 'running',
    error: null,
    steps: {
      maps: { status: 'running' },
      reviews: { status: 'pending' },
      website: { status: 'pending' },
      instagram: { status: 'pending' },
    },
    maps: null,
    competitors: [],
    reviews: null,
    website: null,
    instagram: null,
    instagramMissing: false,
    diagnosis: buildDiagnosis({}),
  };
}

/** Keeps the latest state, recomputes the diagnosis and saves snapshots strictly in order. */
function createRun(initial, save, now, onSaveError) {
  let state = initial;
  let queue = Promise.resolve();

  const commit = (patch) => {
    const next = { ...state, ...patch };
    state = { ...next, diagnosis: buildDiagnosis(next, now()) };
    const snapshot = state;
    queue = queue.then(() => save(snapshot)).catch(onSaveError);
    return queue;
  };
  const step = (name, value, patch = {}) => commit({ ...patch, steps: { ...state.steps, [name]: value } });

  return { commit, step, get state() { return state; } };
}

async function failRun(run, message) {
  await run.step('maps', { status: 'failed', error: message }, { status: 'failed', error: message });
}

/** A place already found by an area search: no new Google Maps run, and the area results are the competitors. */
async function useKnownPlace(run, { item, competitorItems = [] }) {
  const place = { ...normalizePlace(item), matchScore: 1, matchConfidence: 'high', candidates: [] };
  const competitors = normalizeCompetitors(competitorItems, place.placeId, { anySearch: true });
  await run.step('maps', { status: 'done' }, { maps: place, competitors });
  return place;
}

async function findPlace(run, input, deps, country) {
  if (input.known) return useKnownPlace(run, input.known);
  try {
    const items = await deps.runMaps(buildMapsInput(input, { country }));
    const picked = pickTarget(items, input.name);
    if (!picked) {
      await failRun(run, `Não encontrei "${input.name}" em ${input.city}. Confirma o nome e a cidade.`);
      return null;
    }
    const place = {
      ...normalizePlace(picked.item),
      matchScore: picked.score,
      matchConfidence: picked.confidence,
      candidates: picked.candidates,
    };
    await run.step('maps', { status: 'done' }, { maps: place, competitors: normalizeCompetitors(items, place.placeId) });
    return place;
  } catch (error) {
    await failRun(run, error.message);
    return null;
  }
}

async function checkReviews(run, place, deps, limit, now) {
  if (!deps.runReviews || limit <= 0) return run.step('reviews', { status: 'skipped', reason: 'Desativado' });
  await run.step('reviews', { status: 'running' });
  try {
    const items = await deps.runReviews({ placeId: place.placeId, mapsUrl: place.mapsUrl, limit });
    const summary = summarizeReviews(items, { totalCount: place.reviewsCount, now: now() });
    return await run.step('reviews', { status: 'done' }, { reviews: summary });
  } catch (error) {
    return run.step('reviews', { status: 'failed', error: error.message });
  }
}

/** Always returns a website analysis, even when the page could not be scraped. */
async function checkWebsite(run, place, deps) {
  const url = place.website;
  const kind = classifyWebsiteUrl(url);
  const fromUrl = analyzeWebsite({ url, links: url ? [url] : [] });
  const skip = (reason) => run.step('website', { status: 'skipped', reason }, { website: fromUrl });

  if (kind === 'none') return skip('Sem website no Google').then(() => fromUrl);
  if (kind === 'social') return skip('Só tem página social').then(() => fromUrl);
  if (!deps.scrapeWebsite) return skip('Falta FIRECRAWL_API_KEY').then(() => fromUrl);

  await run.step('website', { status: 'running' });
  try {
    const page = await deps.scrapeWebsite(withProtocol(url));
    const website = analyzeWebsite({ url, markdown: page.markdown, links: page.links, statusCode: page.statusCode });
    await run.step('website', { status: 'done' }, { website });
    return website;
  } catch (error) {
    if (error?.pageUnreachable) {
      const website = { ...fromUrl, reachable: false };
      await run.step('website', { status: 'done', note: 'Não foi possível abrir a página.' }, { website });
      return website;
    }
    await run.step('website', { status: 'failed', error: error.message }, { website: fromUrl });
    return fromUrl;
  }
}

async function checkInstagram(run, handle, deps, now) {
  if (!handle) {
    return run.step('instagram', { status: 'skipped', reason: 'Instagram não encontrado' }, { instagramMissing: true });
  }
  if (!deps.runInstagram) return run.step('instagram', { status: 'skipped', reason: 'Falta APIFY_TOKEN' });

  await run.step('instagram', { status: 'running' }, { instagramMissing: false });
  try {
    const profile = normalizeInstagram(await deps.runInstagram(handle), now());
    if (!profile) {
      return await run.step('instagram', { status: 'failed', error: `Não encontrei o perfil @${handle}.` }, { instagram: null });
    }
    return await run.step('instagram', { status: 'done' }, { instagram: profile, instagramMissing: false });
  } catch (error) {
    return run.step('instagram', { status: 'failed', error: error.message });
  }
}

/**
 * Full research for one barbershop.
 * @param {{input: {name: string, city: string, instagram?: string|null}, deps: object,
 *          save: (state: object) => Promise<void>, now?: () => Date, reviewsLimit?: number,
 *          country?: string, onSaveError?: (error: Error) => void}} options
 */
export async function runPipeline({
  input, deps, save, now = () => new Date(), reviewsLimit = DEFAULT_REVIEWS_LIMIT, country, onSaveError = logSaveError,
}) {
  const run = createRun(initialState(), save, now, onSaveError);
  const place = await findPlace(run, input, deps, country);
  if (!place) return run.state;

  const manualHandle = parseInstagramHandle(input.instagram);
  const websiteThenInstagram = async () => {
    const website = await checkWebsite(run, place, deps);
    if (!manualHandle) await checkInstagram(run, website.instagramHandle, deps, now);
  };

  await Promise.all([
    checkReviews(run, place, deps, reviewsLimit, now),
    websiteThenInstagram(),
    manualHandle ? checkInstagram(run, manualHandle, deps, now) : null,
  ]);
  await run.commit({ status: 'done' });
  return run.state;
}

/**
 * Looks up (or replaces) the Instagram profile of an existing search, e.g. when the handle is typed by hand.
 * @param {{state: object, handle: string, deps: object, save: Function, now?: () => Date, onSaveError?: Function}} options
 */
export async function runInstagramStep({ state, handle, deps, save, now = () => new Date(), onSaveError = logSaveError }) {
  const run = createRun(state, save, now, onSaveError);
  await checkInstagram(run, parseInstagramHandle(handle), deps, now);
  return run.state;
}
