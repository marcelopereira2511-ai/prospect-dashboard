// Minimal Supabase REST/Storage client. Runs only on the local server, with the service key.
import { storagePathsOf } from './transcript.js';
import { isUuid } from './ids.js';

const LOOPBACK_HTTP = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;
const RECORDING_ID =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BUCKET = 'recordings';
const TABLE = 'test_recordings';
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {{url: string, key: string} | null} null when Supabase is not configured
 */
export function supabaseConfig(env = process.env) {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = env.SUPABASE_SERVICE_KEY?.trim();
  // https only, except a Supabase running on this machine (local development).
  if (!url || !key || !(url.startsWith('https://') || LOOPBACK_HTTP.test(url))) return null;
  return { url, key };
}

function authHeaders({ key }) {
  // New-style secret keys (sb_secret_...) are not JWTs and go only in `apikey`.
  return key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

export class SupabaseError extends Error {
  constructor(action, status, detail) {
    super(`${action} falhou (${status}): ${detail.slice(0, 300)}`);
    this.status = status;
    this.detail = detail;
  }
}

const KEY_REFUSED = /invalid.*(api key|jws|jwt)|signature|unauthorized/i;
const MISSING_OBJECT = /PGRST205|PGRST204|42P01|bucket not found|does not exist|could not find the table|could not find the '[^']+' column/i;

/**
 * Turns a Supabase failure into a short Portuguese hint about what to fix.
 * Never includes the raw response, only advice, so it is safe to show in the page.
 * @param {unknown} error
 * @returns {string}
 */
export function explainSupabaseError(error) {
  if (error instanceof SupabaseError) {
    if (error.status === 401 || error.status === 403 || KEY_REFUSED.test(error.detail)) {
      return 'O Supabase recusou a chave. Confirma SUPABASE_SERVICE_KEY no .env (tem de ser a service_role ou secret, não a anon).';
    }
    if (MISSING_OBJECT.test(error.detail)) {
      return 'Falta uma tabela, coluna ou bucket no Supabase. Corre os ficheiros da pasta supabase/ (schema.sql, phase2.sql e phase3.sql) no SQL Editor.';
    }
    return `O Supabase respondeu com erro (código ${error.status}). Vê o terminal para o detalhe.`;
  }
  if (error?.name === 'TimeoutError') return 'O Supabase demorou demasiado a responder.';
  return 'Não consegui contactar o Supabase. Confirma SUPABASE_URL no .env e a ligação à internet.';
}

async function expectOk(response, action) {
  if (response.ok) return response;
  const detail = await response.text().catch(() => '');
  throw new SupabaseError(action, response.status, detail);
}

/**
 * Generic PostgREST call for the business sheets. Returns the parsed JSON, or null for an empty body.
 * @param {{url: string, key: string}} cfg
 * @param {'GET'|'POST'|'PATCH'|'DELETE'} method
 * @param {string} pathAndQuery e.g. "businesses?id=eq.123"
 * @param {{body?: unknown, prefer?: string}} [options]
 */
export async function restRequest(cfg, method, pathAndQuery, { body, prefer } = {}) {
  const headers = { ...authHeaders(cfg) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await expectOk(response, `${method} ${pathAndQuery.split('?')[0]}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/** Uploads a private audio file. Never overwrites an existing object. */
export async function uploadAudio(cfg, storagePath, audio, contentType) {
  const response = await fetch(`${cfg.url}/storage/v1/object/${BUCKET}/${storagePath}`, {
    method: 'POST',
    headers: { ...authHeaders(cfg), 'Content-Type': contentType, 'x-upsert': 'false' },
    body: audio,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await expectOk(response, 'Upload do áudio');
}

/** Inserts one recording row. */
export async function insertRecording(cfg, row) {
  const response = await fetch(`${cfg.url}/rest/v1/${TABLE}`, {
    method: 'POST',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(row),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await expectOk(response, 'Gravação na base de dados');
}

/** Most recent recordings, newest first. */
export async function listRecordings(cfg, { limit = 10, businessId = null } = {}) {
  if (businessId !== null && !isUuid(businessId)) throw new TypeError('Identificador inválido.');
  const filter = businessId ? `&business_id=eq.${businessId}` : '';
  const query = `select=id,created_at,mode,duration_s,text,business_id&order=created_at.desc&limit=${limit}${filter}`;
  const response = await fetch(`${cfg.url}/rest/v1/${TABLE}?${query}`, {
    headers: authHeaders(cfg),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await expectOk(response, 'Leitura do histórico');
  return response.json();
}

async function deleteAudio(cfg, paths) {
  const response = await fetch(`${cfg.url}/storage/v1/object/${BUCKET}`, {
    method: 'DELETE',
    headers: { ...authHeaders(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await expectOk(response, 'Apagar o áudio');
}

async function deleteRow(cfg, id) {
  const response = await fetch(`${cfg.url}/rest/v1/${TABLE}?id=eq.${id}`, {
    method: 'DELETE',
    headers: { ...authHeaders(cfg), Prefer: 'return=minimal' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await expectOk(response, 'Apagar o registo');
}

/**
 * Permanently deletes a recording: its audio files first, then its row.
 * If the audio cannot be deleted the row is kept, so the user can simply try again.
 * @returns {Promise<'deleted' | 'not_found'>}
 */
export async function removeRecording(cfg, id) {
  if (!RECORDING_ID.test(id)) throw new TypeError('Identificador inválido.');

  const response = await fetch(`${cfg.url}/rest/v1/${TABLE}?id=eq.${id}&select=tracks`, {
    headers: authHeaders(cfg),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await expectOk(response, 'Leitura da gravação');
  const rows = await response.json();
  if (rows.length === 0) return 'not_found';

  const paths = storagePathsOf(rows[0].tracks);
  if (paths.length > 0) await deleteAudio(cfg, paths);
  await deleteRow(cfg, id);
  return 'deleted';
}
