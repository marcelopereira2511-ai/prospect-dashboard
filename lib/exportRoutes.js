// CSV downloads: every call sheet, or a single one.
import { HttpError, guard } from './http.js';
import { isUuid } from './ids.js';
import { explainSupabaseError } from './supabase.js';
import { getBusinessRow, listAllBusinessRows, rowToBusiness } from './businesses.js';
import { listCalls } from './calls.js';
import { loadScript } from './scriptStore.js';
import { businessesCsv, exportFileName } from './exportCsv.js';

const ALL_PATH = '/api/export/fichas.csv';
const ONE_PATH = /^\/api\/businesses\/([^/]+)\/export\.csv$/;

const db = (action) => guard(action, explainSupabaseError);

/** Calls grouped by business. Without the calls table (phase3.sql not run) the export still works. */
async function callsByBusiness(cfg, businessId) {
  let calls = [];
  try {
    calls = await listCalls(cfg, { businessId });
  } catch (error) {
    console.error(`Exportação sem chamadas: ${error.message}`);
  }
  const grouped = new Map();
  for (const call of calls) grouped.set(call.businessId, [...(grouped.get(call.businessId) ?? []), call]);
  return grouped;
}

/** Button names of the objections, from the current script (ids if it cannot be read). */
async function objectionNames() {
  try {
    const script = await loadScript();
    return Object.fromEntries(script.objections.map((o) => [o.id, o.label]));
  } catch {
    return {};
  }
}

function sendCsv(res, fileName, csv) {
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(csv);
}

/** @returns {(req, res, url: URL) => Promise<boolean>} true when the request was handled here */
export function createExportRoutes({ getSupabase }) {
  return async function handle(req, res, url) {
    const one = url.pathname.match(ONE_PATH);
    if (url.pathname !== ALL_PATH && !one) return false;
    if (req.method !== 'GET') throw new HttpError(405, 'Método não permitido.');
    const cfg = getSupabase();
    if (!cfg) throw new HttpError(503, 'Supabase não está configurado.');

    const businessId = one ? one[1] : null;
    if (businessId !== null && !isUuid(businessId)) throw new HttpError(404, 'Não encontrado.');
    const rows = businessId ? [await db(() => getBusinessRow(cfg, businessId))].filter(Boolean) : await db(() => listAllBusinessRows(cfg));
    if (businessId && rows.length === 0) throw new HttpError(404, 'Esta ficha já não existe.');

    const businesses = rows.map((row) => rowToBusiness(row));
    const csv = businessesCsv(businesses, { callsByBusiness: await callsByBusiness(cfg, businessId), objectionNames: await objectionNames() });
    const fileName = businessId ? exportFileName(`ficha ${businesses[0].maps?.title ?? businesses[0].name}`) : exportFileName('fichas');
    sendCsv(res, fileName, csv);
    return true;
  };
}
