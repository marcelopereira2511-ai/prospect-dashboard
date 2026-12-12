// Business sheets in Supabase: mapping between the research state and the table row, plus CRUD.
import { restRequest } from './supabase.js';
import { isUuid } from './ids.js';
import { initialState } from './pipeline.js';

const STALE_AFTER_MS = 10 * 60_000;
const LIST_COLUMNS = 'id,created_at,updated_at,query_name,query_city,status,error,maps,diagnosis,outcome';

function assertUuid(id) {
  if (!isUuid(id)) throw new TypeError('Identificador inválido.');
}

/** Research state to table columns. */
export function stateToRow(state, now = new Date()) {
  return {
    status: state.status,
    error: state.error,
    steps: state.steps,
    maps: state.maps,
    competitors: state.competitors,
    reviews: state.reviews,
    website: state.website,
    instagram: state.instagram,
    instagram_missing: state.instagramMissing,
    diagnosis: state.diagnosis,
    updated_at: now.toISOString(),
  };
}

/** Table row back to the research state, used to continue a search (e.g. add an Instagram). */
export function rowToState(row) {
  return {
    status: row.status,
    error: row.error ?? null,
    steps: row.steps ?? initialState().steps,
    maps: row.maps ?? null,
    competitors: row.competitors ?? [],
    reviews: row.reviews ?? null,
    website: row.website ?? null,
    instagram: row.instagram ?? null,
    instagramMissing: row.instagram_missing === true,
    diagnosis: row.diagnosis ?? initialState().diagnosis,
  };
}

/** Table row to the shape the browser uses. A search that stopped updating is reported as interrupted. */
export function rowToBusiness(row, now = new Date()) {
  const stale = row.status === 'running' && now.getTime() - Date.parse(row.updated_at) > STALE_AFTER_MS;
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    name: row.query_name,
    city: row.query_city,
    status: stale ? 'failed' : row.status,
    error: stale ? 'A pesquisa foi interrompida. Faz uma nova pesquisa.' : (row.error ?? null),
    steps: row.steps ?? {},
    maps: row.maps ?? null,
    competitors: row.competitors ?? [],
    reviews: row.reviews ?? null,
    website: row.website ?? null,
    instagram: row.instagram ?? null,
    instagramMissing: row.instagram_missing === true,
    diagnosis: row.diagnosis ?? null,
    outcome: row.outcome ?? null,
    notes: row.notes ?? '',
    pain: row.pain ?? '',
    callCard: row.call_card ?? {},
  };
}

/** @returns {Promise<string>} the id of the new row */
export async function createBusiness(cfg, { name, city }) {
  const rows = await restRequest(cfg, 'POST', 'businesses', {
    body: { query_name: name, query_city: city, steps: initialState().steps },
    prefer: 'return=representation',
  });
  return rows[0].id;
}

export async function saveBusinessState(cfg, id, state) {
  assertUuid(id);
  await restRequest(cfg, 'PATCH', `businesses?id=eq.${id}`, { body: stateToRow(state), prefer: 'return=minimal' });
}

/** @returns {Promise<object | null>} the raw row, or null */
export async function getBusinessRow(cfg, id) {
  assertUuid(id);
  const rows = await restRequest(cfg, 'GET', `businesses?id=eq.${id}&select=*`);
  return rows?.[0] ?? null;
}

/** placeId -> sheet id, to tell which places of an area search already have a sheet. */
export async function listPlaceIds(cfg, limit = 5000) {
  const rows = (await restRequest(cfg, 'GET', `businesses?select=id,place_id:maps->>placeId&limit=${limit}`)) ?? [];
  return new Map(rows.map((row) => [row.place_id ?? row.maps?.placeId, row.id]).filter(([placeId]) => placeId));
}

/** Every column of every sheet (for the CSV export), newest first. */
export async function listAllBusinessRows(cfg, limit = 1000) {
  return (await restRequest(cfg, 'GET', `businesses?select=*&order=created_at.desc&limit=${limit}`)) ?? [];
}

export async function listBusinessRows(cfg, limit = 50) {
  return (await restRequest(cfg, 'GET', `businesses?select=${LIST_COLUMNS}&order=created_at.desc&limit=${limit}`)) ?? [];
}

/** Updates only the fields that are present: outcome, notes, pain and/or the cheat-card edits. */
export async function updateBusiness(cfg, id, { outcome, notes, pain, callCard }) {
  assertUuid(id);
  const body = {
    ...(outcome !== undefined && { outcome }),
    ...(notes !== undefined && { notes }),
    ...(pain !== undefined && { pain }),
    ...(callCard !== undefined && { call_card: callCard }),
    updated_at: new Date().toISOString(),
  };
  await restRequest(cfg, 'PATCH', `businesses?id=eq.${id}`, { body, prefer: 'return=minimal' });
}
