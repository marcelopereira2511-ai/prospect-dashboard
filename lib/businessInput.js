// Validation of what the browser sends when creating or editing a business sheet.
import { parseInstagramHandle } from './instagram.js';
import { CARD_FIELDS, BRANCHES } from '../public/call-script.js';

export const OUTCOMES = Object.freeze(['interested', 'callback', 'declined', 'no_answer']);

const NAME_MIN = 2;
const NAME_MAX = 120;
const CITY_MIN = 2;
const CITY_MAX = 80;
const NOTES_MAX = 5000;
const PAIN_MAX = 2000;
const CARD_VALUE_MAX = 200;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const fail = (error) => ({ ok: false, error });

/** @param {unknown} body */
export function parseNewBusiness(body) {
  const name = text(body?.name);
  const city = text(body?.city);
  if (name.length < NAME_MIN || name.length > NAME_MAX || CONTROL_CHARS.test(name)) {
    return fail('Escreve o nome da barbearia.');
  }
  if (city.length < CITY_MIN || city.length > CITY_MAX || CONTROL_CHARS.test(city)) {
    return fail('Escreve a cidade.');
  }
  const rawInstagram = text(body?.instagram);
  const instagram = rawInstagram === '' ? null : parseInstagramHandle(rawInstagram);
  if (rawInstagram !== '' && instagram === null) return fail('O Instagram não parece válido. Usa @nome ou o endereço do perfil.');
  return { ok: true, value: { name, city, instagram } };
}

/**
 * The cheat-card fields typed by hand for one barbershop. Only known fields; "ramo" is "com" or "sem".
 * @param {unknown} raw
 */
export function parseCallCard(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('Cartão inválido.');
  const card = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!CARD_FIELDS.includes(key)) return fail(`Campo do cartão desconhecido: ${key}.`);
    if (typeof value !== 'string' || value.length > CARD_VALUE_MAX || CONTROL_CHARS.test(value)) {
      return fail(`Valor inválido no campo ${key}.`);
    }
    if (key === 'ramo' && !Object.hasOwn(BRANCHES, value)) return fail('Ramo inválido.');
    card[key] = value.trim();
  }
  return { ok: true, value: card };
}

/** @param {unknown} body */
export function parseBusinessPatch(body) {
  const value = {};
  if (body && Object.hasOwn(body, 'outcome')) {
    if (body.outcome !== null && !OUTCOMES.includes(body.outcome)) return fail('Resultado inválido.');
    value.outcome = body.outcome;
  }
  if (body && Object.hasOwn(body, 'notes')) {
    if (typeof body.notes !== 'string' || body.notes.length > NOTES_MAX) return fail('Notas inválidas ou demasiado longas.');
    value.notes = body.notes;
  }
  if (body && Object.hasOwn(body, 'pain')) {
    if (typeof body.pain !== 'string' || body.pain.length > PAIN_MAX) return fail('Dor inválida ou demasiado longa.');
    value.pain = body.pain;
  }
  if (body && Object.hasOwn(body, 'callCard')) {
    const card = parseCallCard(body.callCard);
    if (!card.ok) return card;
    value.callCard = card.value;
  }
  return Object.keys(value).length === 0 ? fail('Nada para atualizar.') : { ok: true, value };
}

/** @param {unknown} body */
export function parseInstagramBody(body) {
  const handle = parseInstagramHandle(text(body?.handle));
  return handle ? { ok: true, value: { handle } } : fail('O Instagram não parece válido. Usa @nome ou o endereço do perfil.');
}
