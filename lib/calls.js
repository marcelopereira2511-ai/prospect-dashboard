// Calls in Supabase: one row per phone call, with the script version, branch, where it stopped,
// the result and the objections heard.
import { restRequest } from './supabase.js';
import { isUuid } from './ids.js';

function assertUuid(id) {
  if (!isUuid(id)) throw new TypeError('Identificador inválido.');
}

export function rowToCall(row) {
  return {
    id: row.id,
    businessId: row.business_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    scriptVersion: row.script_version,
    branch: row.branch ?? null,
    stoppedAt: row.stopped_at ?? null,
    result: row.result ?? null,
    objections: row.objections ?? [],
  };
}

const toColumns = ({ branch, stoppedAt, result, objections }) => ({
  ...(branch !== undefined && { branch }),
  ...(stoppedAt !== undefined && { stopped_at: stoppedAt }),
  ...(result !== undefined && { result }),
  ...(objections !== undefined && { objections }),
});

export async function createCall(cfg, businessId, { scriptVersion, ...fields }) {
  assertUuid(businessId);
  const rows = await restRequest(cfg, 'POST', 'calls', {
    body: { business_id: businessId, script_version: scriptVersion, ...toColumns(fields) },
    prefer: 'return=representation',
  });
  return rowToCall(rows[0]);
}

/**
 * Calls, newest first: all of them, or those of one business.
 * @returns {Promise<object[]>}
 */
export async function listCalls(cfg, { businessId = null, limit = 5000 } = {}) {
  if (businessId !== null) assertUuid(businessId);
  const filter = businessId ? `&business_id=eq.${businessId}` : '';
  const rows = await restRequest(cfg, 'GET', `calls?select=*&order=created_at.desc&limit=${limit}${filter}`);
  return (rows ?? []).map(rowToCall);
}

/** @returns {Promise<object | null>} the updated call, or null when it does not exist */
export async function updateCall(cfg, id, fields) {
  assertUuid(id);
  const rows = await restRequest(cfg, 'PATCH', `calls?id=eq.${id}`, {
    body: { ...toColumns(fields), updated_at: new Date().toISOString() },
    prefer: 'return=representation',
  });
  return rows?.[0] ? rowToCall(rows[0]) : null;
}
