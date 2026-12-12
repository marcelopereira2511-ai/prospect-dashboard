// The call sheets as CSV: one row per barbershop, with the research data, the cheat card,
// the outcome, the notes and a summary of the calls.
import { buildCard, BRANCHES, STOP_STAGES } from '../public/call-script.js';
import { OUTCOME_LABELS } from '../public/format.js';
import { toCsv } from './csv.js';

const LISBON = 'Europe/Lisbon';
const STATUS_LABELS = { done: 'Concluída', running: 'A decorrer', failed: 'Falhou' };
const FILE_NAME_MAX = 60;
// "sv-SE" gives the unambiguous 2026-11-05 14:05 format, which Excel recognises.
const dateTimeFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: LISBON, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: LISBON, year: 'numeric', month: '2-digit', day: '2-digit' });

const formatWith = (format) => (iso) => {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? format.format(time) : '';
};
const formatDateTime = formatWith(dateTimeFormat);
const formatDate = formatWith(dateFormat);
const decimal = (value) => (typeof value === 'number' ? value.toFixed(1).replace('.', ',') : '');
const percent = (rate) => (Number.isFinite(rate) ? `${Math.round(rate * 100)}%` : '');
const count = (value) => (Number.isFinite(value) ? value : '');
const tagLabels = (business, tone) => (business.diagnosis?.tags ?? []).filter((t) => t.tone === tone).map((t) => t.label).join(' | ');

/** "+351 912 345 678" -> "00351 912 345 678": same number, but Excel cannot read it as a formula. */
export function phoneForCsv(phone) {
  if (!phone) return '';
  const text = String(phone).trim();
  return text.startsWith('+') ? `00${text.slice(1)}` : text;
}

/** [header, (business, context) => value] */
const COLUMNS = [
  ['Nome', (b) => b.maps?.title ?? b.name],
  ['Cidade', (b) => b.city],
  ['Morada', (b) => b.maps?.address],
  ['Telefone', (b) => phoneForCsv(b.maps?.phone)],
  ['Website', (b) => b.maps?.website],
  ['Google Maps', (b) => b.maps?.mapsUrl],
  ['Nota', (b) => decimal(b.maps?.rating)],
  ['Reviews', (b) => count(b.maps?.reviewsCount)],
  ['Reviews 90 dias', (b) => count(b.reviews?.recent90d)],
  ['Última review', (b) => formatDate(b.reviews?.lastReviewAt)],
  ['Respostas do dono', (b) => percent(b.reviews?.ownerReplyRate)],
  ['Perfil Google reclamado', (b) => (b.maps ? (b.maps.unclaimed ? 'Não' : 'Sim') : '')],
  ['Fotos', (b) => count(b.maps?.imagesCount)],
  ['Instagram', (b) => (b.instagram ? `@${b.instagram.handle}` : '')],
  ['Seguidores', (b) => count(b.instagram?.followers)],
  ['Último post', (b) => formatDate(b.instagram?.lastPostAt)],
  ['Link na bio', (b) => b.instagram?.externalUrl],
  ['Ramo (provável)', (b, c) => BRANCHES[c.card.ramo.value]],
  ['Plataforma', (b, c) => c.card.plataforma.value],
  ['Oportunidades', (b) => tagLabels(b, 'weak')],
  ['Pontos fortes', (b) => tagLabels(b, 'good')],
  ['Atividade online desde', (b) => (b.diagnosis?.age ? `${new Date(b.diagnosis.age.since).getUTCFullYear()} (${b.diagnosis.age.source})` : '')],
  ['Resultado', (b) => OUTCOME_LABELS[b.outcome]],
  ['Nome do contacto', (b, c) => c.card.nome.value],
  ['Elogio', (b, c) => c.card.elogio.value],
  ['Dor', (b) => b.pain],
  ['Notas', (b) => b.notes],
  ['Chamadas', (b, c) => c.calls.length],
  ['Última chamada', (b, c) => formatDateTime(c.lastCall?.createdAt)],
  ['Resultado da última chamada', (b, c) => OUTCOME_LABELS[c.lastCall?.result]],
  ['Parou em', (b, c) => STOP_STAGES[c.lastCall?.stoppedAt]],
  ['Objeções da última chamada', (b, c) => (c.lastCall?.objections ?? []).map((o) => c.objectionNames[o.id] ?? o.id).join(', ')],
  ['Estado da pesquisa', (b) => STATUS_LABELS[b.status]],
  ['Criada em', (b) => formatDateTime(b.createdAt)],
  ['ID', (b) => b.id],
];

export const EXPORT_HEADERS = Object.freeze(COLUMNS.map(([header]) => header));

/**
 * One CSV row for a barbershop.
 * @param {object} business as returned by rowToBusiness
 * @param {{calls?: object[], objectionNames?: Record<string, string>, now?: Date}} [context] calls newest first
 */
export function businessRow(business, { calls = [], objectionNames = {}, now = new Date() } = {}) {
  const context = { card: buildCard(business, business.callCard ?? {}, now), calls, lastCall: calls[0] ?? null, objectionNames };
  return COLUMNS.map(([, value]) => value(business, context) ?? '');
}

/** @param {Map<string, object[]>} [callsByBusiness] calls of each business, newest first */
export function businessesCsv(businesses, { callsByBusiness = new Map(), objectionNames = {}, now = new Date() } = {}) {
  return toCsv(EXPORT_HEADERS, businesses.map((b) => businessRow(b, { calls: callsByBusiness.get(b.id) ?? [], objectionNames, now })));
}

/** "Barber Shop Martins" -> "barber-shop-martins-2026-11-05.csv" (ASCII only, safe in a download header). */
export function exportFileName(base, now = new Date()) {
  const slug = String(base ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, FILE_NAME_MAX) || 'fichas';
  return `${slug}-${dateFormat.format(now)}.csv`;
}
