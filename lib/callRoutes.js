// HTTP routes for the call log: create a call and update it.
import { HttpError, sendJson, readJson, guard } from './http.js';
import { isUuid } from './ids.js';
import { explainSupabaseError } from './supabase.js';
import { getBusinessRow } from './businesses.js';
import { createCall, updateCall } from './calls.js';
import { parseNewCall, parseCallPatch } from './callInput.js';

const NEW_CALL_PATH = /^\/api\/businesses\/([^/]+)\/calls$/;
const CALL_PATH = /^\/api\/calls\/([^/]+)$/;

const db = (action) => guard(action, explainSupabaseError);

/**
 * @param {{getSupabase: () => ({url: string, key: string} | null)}} options
 * @returns {(req, res, url: URL) => Promise<boolean>} true when the request was handled here
 */
export function createCallRoutes({ getSupabase }) {
  async function create(req, res, cfg, businessId) {
    const parsed = parseNewCall(await readJson(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    const business = await db(() => getBusinessRow(cfg, businessId));
    if (!business) throw new HttpError(404, 'Esta ficha já não existe.');
    sendJson(res, 201, { call: await db(() => createCall(cfg, businessId, parsed.value)) });
  }

  async function patch(req, res, cfg, id) {
    const parsed = parseCallPatch(await readJson(req));
    if (!parsed.ok) throw new HttpError(400, parsed.error);
    const call = await db(() => updateCall(cfg, id, parsed.value));
    if (!call) throw new HttpError(404, 'Esta chamada já não existe.');
    sendJson(res, 200, { call });
  }

  return async function handle(req, res, url) {
    const newCall = url.pathname.match(NEW_CALL_PATH);
    const existing = url.pathname.match(CALL_PATH);
    if (!newCall && !existing) return false;

    const cfg = getSupabase();
    if (!cfg) throw new HttpError(503, 'Supabase não está configurado.');
    const id = (newCall ?? existing)[1];
    if (!isUuid(id)) throw new HttpError(404, 'Não encontrado.');

    if (newCall && req.method === 'POST') await create(req, res, cfg, id);
    else if (existing && req.method === 'PATCH') await patch(req, res, cfg, id);
    else throw new HttpError(405, 'Método não permitido.');
    return true;
  };
}
