// HTTP routes for the area search: find barbershops (phase 1), then create the chosen sheets in a queue.
import { HttpError, sendJson, readJson, guard } from './http.js';
import { explainSupabaseError } from './supabase.js';
import { createBusiness, saveBusinessState, listPlaceIds } from './businesses.js';
import { initialState, runPipeline } from './pipeline.js';
import { parseDiscoveryRequest, parseCreateRequest, buildDiscoveryInput, rankDiscovery, cleanItems } from './discovery.js';
import { createDiscoveryStore } from './discoveryStore.js';
import { createQueue } from './queue.js';

const SEARCH_PATH = '/api/discover';
const ENTRY_PATH = /^\/api\/discover\/([0-9a-f-]{36})(\/create)?$/;
// Two sheets at a time keeps the Apify free plan within its memory limit.
const CONCURRENT_SHEETS = 2;

const db = (action) => guard(action, explainSupabaseError);

const view = (entry) => ({
  discoveryId: entry.id,
  city: entry.city,
  term: entry.term,
  results: entry.results,
  jobs: Object.fromEntries(entry.jobs),
});

/**
 * @param {{getSupabase: Function, deps: object, reviewsLimit: number, country?: string, store?: object, queue?: object}} options
 * @returns {(req, res, url: URL) => Promise<boolean>} true when the request was handled here
 */
export function createDiscoveryRoutes({ getSupabase, deps, reviewsLimit, country, store = createDiscoveryStore(), queue = createQueue(CONCURRENT_SHEETS) }) {
  async function search(req, res, cfg) {
    const parsed = parseDiscoveryRequest(await readJson(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    if (!deps.runMaps) throw new HttpError(503, 'Falta APIFY_TOKEN no ficheiro .env.');
    let items;
    try {
      items = cleanItems(await deps.runMaps(buildDiscoveryInput(parsed.value, { country })));
    } catch (error) {
      throw new HttpError(502, error.message);
    }
    const existing = await db(() => listPlaceIds(cfg));
    const id = store.save({ ...parsed.value, items, results: rankDiscovery(items, { existing }) });
    sendJson(res, 200, view(store.get(id)));
  }

  /** One chosen place: create its sheet and run the usual research, without a new Google Maps search. */
  async function runJob(cfg, entry, placeId) {
    const item = entry.items.get(placeId);
    let businessId = null;
    store.setJob(entry.id, placeId, { status: 'running' });
    try {
      businessId = await createBusiness(cfg, { name: item.title, city: entry.city });
      store.setJob(entry.id, placeId, { businessId });
      const state = await runPipeline({
        input: { name: item.title, city: entry.city, known: { item, competitorItems: [...entry.items.values()] } },
        deps,
        reviewsLimit,
        country,
        save: (snapshot) => saveBusinessState(cfg, businessId, snapshot),
      });
      store.setJob(entry.id, placeId, { status: state.status === 'failed' ? 'failed' : 'done', error: state.error });
    } catch (error) {
      console.error('A ficha da pesquisa por zona falhou:', error.message);
      store.setJob(entry.id, placeId, { status: 'failed', error: 'Não consegui criar esta ficha.' });
      if (businessId) {
        const failed = { ...initialState(), status: 'failed', error: 'A pesquisa falhou por um erro inesperado.' };
        await saveBusinessState(cfg, businessId, failed).catch((saveError) => console.error(saveError.message));
      }
    }
  }

  async function create(req, res, cfg, entry) {
    const parsed = parseCreateRequest(await readJson(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    const results = new Map(entry.results.map((result) => [result.placeId, result]));
    const unusable = parsed.value.placeIds.find((placeId) => {
      const result = results.get(placeId);
      return !result || result.closed || result.existingBusinessId || entry.jobs.has(placeId);
    });
    if (unusable) throw new HttpError(400, 'Uma das escolhidas não pode ser usada: já tem ficha, está encerrada ou já foi pedida.');

    for (const placeId of parsed.value.placeIds) {
      store.setJob(entry.id, placeId, { status: 'queued', businessId: null, error: null });
      queue.push(() => runJob(cfg, entry, placeId));
    }
    sendJson(res, 202, view(entry));
  }

  return async function handle(req, res, url) {
    const match = url.pathname.match(ENTRY_PATH);
    if (url.pathname !== SEARCH_PATH && !match) return false;
    const cfg = getSupabase();
    if (!cfg) throw new HttpError(503, 'Supabase não está configurado.');

    if (!match) {
      if (req.method !== 'POST') throw new HttpError(405, 'Método não permitido.');
      await search(req, res, cfg);
      return true;
    }
    const entry = store.get(match[1]);
    if (!entry) throw new HttpError(404, 'Esta pesquisa expirou (ou o servidor foi reiniciado). Faz uma nova.');
    if (match[2] && req.method === 'POST') await create(req, res, cfg, entry);
    else if (!match[2] && req.method === 'GET') sendJson(res, 200, view(entry));
    else throw new HttpError(405, 'Método não permitido.');
    return true;
  };
}
