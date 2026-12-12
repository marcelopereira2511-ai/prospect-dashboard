// The call script engine. Pure functions shared by the call tab (browser) and the tests (Node):
// no DOM and no network here.
import { findBookingProvider } from './booking.js';

export const SCRIPT_STEP_IDS = Object.freeze(['abertura', 'ponte', 'descobrir', 'dor', 'valor', 'pedido', 'fecho']);
/** Steps with a "sem plataforma" and a "com plataforma" version. */
export const BRANCH_STEP_IDS = Object.freeze(['descobrir', 'valor']);
export const OBJECTION_IDS = Object.freeze(['preco', 'a-tratar', 'ja-ligaram', 'mensagem', 'fresha', 'estou-cheio']);
export const STOP_STAGES = Object.freeze({
  abertura: 'Abertura', ponte: 'Ponte', descoberta: 'Descoberta', dor: 'Dor', pedido: 'Pedido', fecho: 'Fecho',
});
export const BRANCHES = Object.freeze({ sem: 'Sem plataforma', com: 'Com plataforma' });
export const TEMPLATE_FIELDS = Object.freeze(['barbearia', 'nome', 'elogio', 'plataforma', 'dor', 'dia', 'hora A', 'hora B', 'hora']);
export const SETTING_FLAGS = Object.freeze(['lembretes', 'dominioIncluido']);
export const SCRIPT_FLAGS = Object.freeze([...SETTING_FLAGS, 'duasHoras', 'umaHora', 'semIntervalo']);
export const CARD_FIELDS = Object.freeze(['barbearia', 'nome', 'elogio', 'ramo', 'plataforma', 'intervalo']);

const FIELD_TOKEN = /\[([^\]\n]{1,30})\]/g;
const DAY_MS = 86_400_000;
const MINUTES_IN_DAY = 24 * 60;
const QUARTER = 15;
const CALL_AFTER_START = 15;
const CALL_BEFORE_END = 30;
const DAYS_AHEAD = 7;
const REPLY_PRAISE_MIN_RATE = 0.5;
const REPLY_PRAISE_MIN_REVIEWS = 10;
const INSTAGRAM_PRAISE_MAX_DAYS = 30;

const DAY_KEYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const ENGLISH_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_LABELS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const CLOSED = /\b(encerrado|fechado|closed)\b/;
const ALL_DAY = /24\s*horas|24\s*hours/;
const TIME = /(\d{1,2})[:h.](\d{2})/g;

const normalize = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/* ---------- Template fields ---------- */

/** The field names used in a text, e.g. "Olá [nome]" -> ["nome"]. */
export function templateFields(text) {
  return [...String(text ?? '').matchAll(FIELD_TOKEN)].map((match) => match[1].trim());
}

/**
 * Splits a script line into plain text and fields. A field without a value is marked `missing`,
 * so the page can highlight its name. Nothing here is ever treated as HTML.
 * @returns {({text: string} | {field: string, value: string} | {field: string, missing: true})[]}
 */
export function fillTemplate(text, values = {}) {
  const source = String(text ?? '');
  const segments = [];
  let last = 0;
  for (const match of source.matchAll(FIELD_TOKEN)) {
    if (match.index > last) segments.push({ text: source.slice(last, match.index) });
    const field = match[1].trim();
    const value = typeof values[field] === 'string' ? values[field].trim() : '';
    segments.push(value ? { field, value } : { field, missing: true });
    last = match.index + match[0].length;
  }
  if (last < source.length) segments.push({ text: source.slice(last) });
  return segments;
}

/* ---------- Opening hours ---------- */

/** "terça-feira" -> 2, "Sábado" -> 6, "monday" -> 1, unknown -> -1 (0 = Sunday, like Date#getDay). */
export function dayIndex(name) {
  const key = normalize(name).trim().split(/[-\s]/)[0];
  const portuguese = DAY_KEYS.indexOf(key);
  return portuguese >= 0 ? portuguese : ENGLISH_DAYS.indexOf(key);
}

/**
 * Google hours as the Apify scraper gives them: "09:30 to 12:00, 14:00 to 18:30", "Encerrado", ...
 * @returns {{closed: boolean, allDay: boolean, ranges: {start: number, end: number}[]}} minutes since midnight
 */
export function parseHours(text) {
  const clean = normalize(text);
  if (CLOSED.test(clean)) return { closed: true, allDay: false, ranges: [] };
  if (ALL_DAY.test(clean)) return { closed: false, allDay: true, ranges: [] };
  const minutes = [...clean.matchAll(TIME)]
    .map(([, hours, mins]) => Number(hours) * 60 + Number(mins))
    .filter((value) => value <= MINUTES_IN_DAY);
  const ranges = [];
  for (let i = 0; i + 1 < minutes.length; i += 2) {
    if (minutes[i] < minutes[i + 1]) ranges.push({ start: minutes[i], end: minutes[i + 1] });
  }
  return { closed: false, allDay: false, ranges };
}

/** The first pause between two shifts, or null. */
export function breakOf(day) {
  const ranges = day?.ranges ?? [];
  for (let i = 0; i + 1 < ranges.length; i += 1) {
    if (ranges[i + 1].start > ranges[i].end) return { start: ranges[i].end, end: ranges[i + 1].start };
  }
  return null;
}

/** 735 -> "12:15" */
export function formatMinutes(total) {
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function hoursForDay(openingHours, index) {
  const entry = (Array.isArray(openingHours) ? openingHours : []).find((d) => dayIndex(d?.day) === index);
  return entry ? parseHours(entry.hours) : null;
}

const isOpen = (day) => Boolean(day) && (day.allDay || day.ranges.length > 0);

/** The card line for today: "Ligar 12:00–14:00", "sem pausa detetada", "fechado hoje" or "sem horário no Google". */
export function todayBreakLabel(openingHours, now = new Date()) {
  const today = hoursForDay(openingHours, now.getDay());
  if (!today) return 'sem horário no Google';
  if (today.closed) return 'fechado hoje';
  const pause = breakOf(today);
  return pause ? `Ligar ${formatMinutes(pause.start)}–${formatMinutes(pause.end)}` : 'sem pausa detetada';
}

function dayLabel(offset, index) {
  if (offset === 1) return `amanhã, ${DAY_LABELS[index]}`;
  if (offset === DAYS_AHEAD) return `${DAY_LABELS[index]} da próxima semana`;
  return DAY_LABELS[index];
}

/** The next day (after today) the barbershop is open, with its pause. */
export function nextOpenDay(openingHours, now = new Date()) {
  for (let offset = 1; offset <= DAYS_AHEAD; offset += 1) {
    const index = (now.getDay() + offset) % 7;
    const day = hoursForDay(openingHours, index);
    if (isOpen(day)) return { offset, dayIndex: index, label: dayLabel(offset, index), pause: breakOf(day) };
  }
  return null;
}

/** Hour A = start + 15 min (rounded up), hour B = end − 30 min (rounded down). B only when it is after A. */
export function suggestHours(pause) {
  if (!pause) return null;
  const a = Math.ceil((pause.start + CALL_AFTER_START) / QUARTER) * QUARTER;
  if (a > pause.end - QUARTER) return null;
  const b = Math.floor((pause.end - CALL_BEFORE_END) / QUARTER) * QUARTER;
  return { a: formatMinutes(a), b: b > a ? formatMinutes(b) : null };
}

/** Values for [dia], [hora A] and [hora B] in the closing step, from the next open day. */
export function closingSlots(openingHours, now = new Date()) {
  const day = nextOpenDay(openingHours, now);
  const hours = suggestHours(day?.pause ?? null);
  return {
    dia: day?.label ?? '',
    horaA: hours?.a ?? '',
    horaB: hours?.b ?? '',
    flags: { duasHoras: Boolean(hours?.b), umaHora: Boolean(hours && !hours.b), semIntervalo: !hours },
  };
}

/* ---------- Branch, platform and praise ---------- */

/** "com" when a booking platform shows up on Google, the website or the Instagram link; otherwise "sem". */
export function detectPlatform(business) {
  const bookingLinks = business?.maps?.bookingLinks ?? [];
  const found = [
    ['Google', findBookingProvider(bookingLinks.join(' '))],
    ['website', business?.website?.bookingProvider ?? null],
    ['Instagram', findBookingProvider(business?.instagram?.externalUrl ?? '')],
  ].find(([, platform]) => platform);
  if (found) return { branch: 'com', platform: found[1], source: found[0] };
  if (bookingLinks.length > 0) return { branch: 'com', platform: null, source: 'Google' };
  if (business?.website?.hasBooking) return { branch: 'com', platform: null, source: 'website' };
  return { branch: 'sem', platform: null, source: null };
}

const decimal = (value) => String(value).replace('.', ',');
const daysSince = (iso, now) => (now.getTime() - Date.parse(iso)) / DAY_MS;

/** A short, true compliment that fits "Estive a ver [elogio] e…". Null when nothing qualifies. */
export function pickPraise(business, now = new Date()) {
  const strengths = new Set((business?.diagnosis?.strengths ?? []).map((s) => s.tagId));
  const { maps, reviews, instagram } = business ?? {};
  if (strengths.has('rating-high') && typeof maps?.rating === 'number') {
    return { text: `a vossa nota de ${decimal(maps.rating)} no Google`, source: 'Google' };
  }
  if (strengths.has('many-reviews') && maps?.reviewsCount) {
    return { text: `as ${maps.reviewsCount} reviews que têm no Google`, source: 'Google' };
  }
  if (strengths.has('reviews-active')) return { text: 'as reviews recentes que vos deixam no Google', source: 'Google' };
  if (reviews?.fetched >= REPLY_PRAISE_MIN_REVIEWS && reviews.ownerReplyRate >= REPLY_PRAISE_MIN_RATE) {
    return { text: 'a forma como respondem às reviews no Google', source: 'Google' };
  }
  if (instagram?.lastPostAt && !instagram.isPrivate && daysSince(instagram.lastPostAt, now) < INSTAGRAM_PRAISE_MAX_DAYS) {
    return { text: 'o vosso Instagram', source: 'Instagram' };
  }
  return null;
}

/* ---------- Cheat card ---------- */

function autoCard(business, now) {
  const praise = pickPraise(business, now);
  const platform = detectPlatform(business);
  const fromInstagram = (source) => (source === 'Instagram' ? ['a confirmar'] : []);
  return {
    barbearia: { value: business?.maps?.title ?? business?.name ?? '', flags: [] },
    nome: { value: '', flags: [] },
    elogio: { value: praise?.text ?? '', flags: fromInstagram(praise?.source) },
    ramo: { value: platform.branch, flags: [] },
    plataforma: {
      value: platform.platform ?? (platform.branch === 'com' ? 'não identificada' : 'nenhuma detetada'),
      flags: fromInstagram(platform.source),
      known: Boolean(platform.platform),
    },
    intervalo: { value: todayBreakLabel(business?.maps?.openingHours, now), flags: [] },
  };
}

/**
 * The cheat card: automatic values, replaced by what was typed for this barbershop.
 * Each field: {value, auto, edited, flags}. The branch is always shown as "provável".
 */
export function buildCard(business, overrides = {}, now = new Date()) {
  const auto = autoCard(business, now);
  return Object.fromEntries(
    CARD_FIELDS.map((key) => {
      const field = auto[key];
      const edited = typeof overrides?.[key] === 'string';
      const flags = key === 'ramo' ? ['provável'] : edited ? [] : field.flags;
      const value = edited ? overrides[key] : field.value;
      return [key, { value, auto: field.value, edited, flags, known: edited || Boolean(field.known) }];
    }),
  );
}

/** Values for the [fields] of the script. An unknown platform stays empty, so it is highlighted. */
export function templateValues({ card, pain = '', closing }) {
  return {
    barbearia: card.barbearia.value,
    nome: card.nome.value,
    elogio: card.elogio.value,
    plataforma: card.plataforma.known ? card.plataforma.value : '',
    dor: pain,
    dia: closing.dia,
    'hora A': closing.horaA,
    'hora B': closing.horaB,
    hora: '',
  };
}

/* ---------- Script resolution ---------- */

/** Flags that decide which lines are shown: the two settings plus the closing-hours situation. */
export function scriptFlags(settings, closing) {
  return {
    lembretes: settings?.lembretes === true,
    dominioIncluido: settings?.dominioIncluido === true,
    ...closing.flags,
  };
}

/** `when: "lembretes"` shows a line only if the flag is on; `when: "!dominioIncluido"` only if it is off. */
export function isVisible(when, flags) {
  if (!when) return true;
  const negated = when.startsWith('!');
  const value = Boolean(flags?.[negated ? when.slice(1) : when]);
  return negated ? !value : value;
}

/** The lines of a step for the chosen branch, without the ones the flags hide. */
export function stepBlocks(step, { branch, flags }) {
  const blocks = step?.branches ? step.branches[branch] ?? [] : step?.blocks ?? [];
  return blocks.filter((block) => isVisible(block.when, flags));
}

/** The lines of an objection answer, without the ones the flags hide. */
export function objectionBlocks(objection, flags) {
  return (objection?.blocks ?? []).filter((block) => isVisible(block.when, flags));
}
