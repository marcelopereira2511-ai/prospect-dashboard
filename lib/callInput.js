// Validation of what the browser sends about a call: branch, where it stopped, result and objections.
import { STOP_STAGES, BRANCHES, OBJECTION_IDS } from '../public/call-script.js';
import { OUTCOMES } from './businessInput.js';

const VERSION = /^v\d{1,3}$/;
const MAX_OBJECTIONS = 50;
const MAX_DATE_LENGTH = 40;

const fail = (error) => ({ ok: false, error });

function parseObjections(raw) {
  if (!Array.isArray(raw) || raw.length > MAX_OBJECTIONS) return null;
  const parsed = [];
  for (const item of raw) {
    const validDate = typeof item?.at === 'string' && item.at.length <= MAX_DATE_LENGTH && Number.isFinite(Date.parse(item.at));
    if (!OBJECTION_IDS.includes(item?.id) || !validDate) return null;
    parsed.push({ id: item.id, at: new Date(item.at).toISOString() });
  }
  return parsed;
}

/** Each field is optional; `null` clears branch, stoppedAt or result. */
function parseCallFields(body) {
  const value = {};
  if (body && Object.hasOwn(body, 'branch')) {
    if (body.branch !== null && !Object.hasOwn(BRANCHES, body.branch)) return fail('Ramo inválido.');
    value.branch = body.branch;
  }
  if (body && Object.hasOwn(body, 'stoppedAt')) {
    if (body.stoppedAt !== null && !Object.hasOwn(STOP_STAGES, body.stoppedAt)) return fail('Passo inválido.');
    value.stoppedAt = body.stoppedAt;
  }
  if (body && Object.hasOwn(body, 'result')) {
    if (body.result !== null && !OUTCOMES.includes(body.result)) return fail('Resultado inválido.');
    value.result = body.result;
  }
  if (body && Object.hasOwn(body, 'objections')) {
    const objections = parseObjections(body.objections);
    if (!objections) return fail('Objeções inválidas.');
    value.objections = objections;
  }
  return { ok: true, value };
}

/** @param {unknown} body */
export function parseNewCall(body) {
  if (!VERSION.test(body?.scriptVersion ?? '')) return fail('Versão do script inválida.');
  const fields = parseCallFields(body);
  return fields.ok ? { ok: true, value: { scriptVersion: body.scriptVersion, ...fields.value } } : fields;
}

/** @param {unknown} body */
export function parseCallPatch(body) {
  const fields = parseCallFields(body);
  if (!fields.ok) return fields;
  return Object.keys(fields.value).length === 0 ? fail('Nada para atualizar.') : fields;
}
