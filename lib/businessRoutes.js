// HTTP routes for the business sheets: create a search, read it, edit outcome/notes, add an Instagram.
import { HttpError, sendJson, readJson, guard } from './http.js';
import { isUuid } from './ids.js';
import { explainSupabaseError } from './supabase.js';
import { initialState, runPipeline, runInstagramStep } from './pipeline.js';
import {
  createBusiness,
  saveBusinessState,
  getBusinessRow,
  listBusinessRows,
  updateBusiness,
  rowToBusiness,
  rowToState,
} from './businesses.js';
import { parseNewBusiness, parseBusinessPatch, parseInstagramBody } from './businessInput.js';

const PATH = /^\/api\/businesses(?:\/([^/]+))?(?:\/(instagram))?$/;

/** Database errors become a 502 with advice; our own HttpErrors pass through. */
const db = (action) => guard(action, explainSupabaseError);

/**
 * @param {{getSupabase: () => ({url: string, key: string} | null), deps: object, reviewsLimit: number, country?: string}} options
 * @returns {(req, res, url: URL) => Promise<boolean>} true when the request was handled here
 */
export function createBusinessRoutes({ getSupabase, deps, reviewsLimit, country }) {
  const save = (cfg, id) => (state) => saveBusinessState(cfg, id, state);

  async function load(cfg, id) {
    const row = await db(() => getBusinessRow(cfg, id));
    if (!row) throw new HttpError(404, 'Esta ficha já não existe.');
    return row;
  }

  function startSearch(cfg, id, input) {
    runPipeline({ input, deps, reviewsLimit, country, save: save(cfg, id) }).catch(async (error) => {
      console.error('A pesquisa falhou:', error.message);
      const failed = { ...initialState(), status: 'failed', error: 'A pesquisa falhou por um erro inesperado.' };
      await saveBusinessState(cfg, id, failed).catch((saveError) => console.error(saveError.message));
    });
  }

  async function create(req, res, cfg) {
    const parsed = parseNewBusiness(await readJson(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    if (!deps.runMaps) throw new HttpError(503, 'Falta APIFY_TOKEN no ficheiro .env.');
    const id = await db(() => createBusiness(cfg, parsed.value));
    startSearch(cfg, id, parsed.value);
    sendJson(res, 202, { id });
  }

  async function list(res, cfg) {
    const rows = await db(() => listBusinessRows(cfg));
    sendJson(res, 200, { businesses: rows.map((row) => rowToBusiness(row)) });
  }

  async function show(res, cfg, id) {
    sendJson(res, 200, { business: rowToBusiness(await load(cfg, id)) });
  }

  async function patch(req, res, cfg, id) {
    const parsed = parseBusinessPatch(await readJson(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    await load(cfg, id);
    await db(() => updateBusiness(cfg, id, parsed.value));
    sendJson(res, 200, { business: rowToBusiness(await load(cfg, id)) });
  }

  async function setInstagram(req, res, cfg, id) {
    const parsed = parseInstagramBody(await readJson(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    if (!deps.runInstagram) throw new HttpError(503, 'Falta APIFY_TOKEN no ficheiro .env.');

    const row = await load(cfg, id);
    if (row.status === 'running') throw new HttpError(409, 'A pesquisa ainda está a decorrer.');
    await runInstagramStep({ state: rowToState(row), handle: parsed.value.handle, deps, save: save(cfg, id) });
    sendJson(res, 200, { business: rowToBusiness(await load(cfg, id)) });
  }

  return async function handle(req, res, url) {
    const match = url.pathname.match(PATH);
    if (!match) return false;
    const [, id, sub] = match;
    const cfg = getSupabase();
    if (!cfg) throw new HttpError(503, 'Supabase não está configurado.');
    if (id !== undefined && !isUuid(id)) throw new HttpError(404, 'Não encontrado.');

    const { method } = req;
    if (!id && method === 'GET') await list(res, cfg);
    else if (!id && method === 'POST') await create(req, res, cfg);
    else if (id && !sub && method === 'GET') await show(res, cfg, id);
    else if (id && !sub && method === 'PATCH') await patch(req, res, cfg, id);
    else if (id && sub === 'instagram' && method === 'POST') await setInstagram(req, res, cfg, id);
    else throw new HttpError(405, 'Método não permitido.');
    return true;
  };
}
