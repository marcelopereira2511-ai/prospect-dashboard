// Finding new barbershops in an area (phase 1): one cheap Google Maps search and a first score
// from the Google data only. You then choose which ones get a full call sheet.
import { buildLocation, normalizePlace } from './maps.js';
import { classifyWebsiteUrl } from './website.js';

export const DISCOVERY_SIZES = Object.freeze([10, 20, 30, 50]);
export const DEFAULT_SIZE = 20;
export const DEFAULT_TERM = 'barbearia';
export const MAX_BATCH = 20;

const CITY_MIN = 2;
const CITY_MAX = 80;
const TERM_MIN = 2;
const TERM_MAX = 60;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const PLACE_ID = /^[\w-]{6,128}$/;
const FEW_REVIEWS = 30;
const BELOW_MEDIAN_RATIO = 0.5;
const FEW_PHOTOS = 10;
const LOW_RATING = 4.3;
const MIN_REVIEWS_FOR_RATING = 10;
/** Points of each signal. Positive: more reason to call. Negative: less. */
export const POINTS = Object.freeze({ noWebsite: 3, socialOnly: 2, unclaimed: 2, fewReviews: 2, fewPhotos: 1, lowRating: 1, hasBooking: -2 });

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const fail = (error) => ({ ok: false, error });
const decimal = (value) => value.toFixed(1).replace('.', ',');

/** @param {unknown} body {city, term?, limit?} */
export function parseDiscoveryRequest(body) {
  const city = text(body?.city);
  const term = text(body?.term) || DEFAULT_TERM;
  const limit = Number(body?.limit ?? DEFAULT_SIZE);
  if (city.length < CITY_MIN || city.length > CITY_MAX || CONTROL_CHARS.test(city)) return fail('Escreve a zona ou cidade.');
  if (term.length < TERM_MIN || term.length > TERM_MAX || CONTROL_CHARS.test(term)) return fail('O termo de pesquisa não é válido.');
  if (!DISCOVERY_SIZES.includes(limit)) return fail(`Escolhe ${DISCOVERY_SIZES.join(', ')} resultados.`);
  return { ok: true, value: { city, term, limit } };
}

/** @param {unknown} body {placeIds: string[]} */
export function parseCreateRequest(body) {
  const ids = body?.placeIds;
  if (!Array.isArray(ids) || ids.length === 0) return fail('Escolhe pelo menos uma barbearia.');
  if (ids.length > MAX_BATCH) return fail(`No máximo ${MAX_BATCH} fichas de cada vez.`);
  if (!ids.every((id) => typeof id === 'string' && PLACE_ID.test(id))) return fail('Identificador de local inválido.');
  return { ok: true, value: { placeIds: [...new Set(ids)] } };
}

/** One Google Maps run for the whole area. */
export function buildDiscoveryInput({ city, term, limit }, { country } = {}) {
  return { searchStringsArray: [term], locationQuery: buildLocation(city, country), maxCrawledPlacesPerSearch: limit, language: 'pt-PT' };
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/**
 * First score of a place from its Google data.
 * @param {object} place a normalized place (see normalizePlace)
 * @returns {{score: number|null, closed: boolean, reasons: {label: string, tone: 'weak'|'good'|'info'}[]}}
 */
export function scorePlace(place, { medianReviews = 0 } = {}) {
  if (place.permanentlyClosed) return { score: null, closed: true, reasons: [{ label: 'Encerrada no Google', tone: 'info' }] };
  const reasons = [];
  let score = 0;
  const add = (points, label) => {
    score += points;
    reasons.push({ label, tone: points > 0 ? 'weak' : 'good' });
  };
  const websiteKind = classifyWebsiteUrl(place.website);
  if (websiteKind === 'none') add(POINTS.noWebsite, 'Sem website');
  else if (websiteKind === 'social') add(POINTS.socialOnly, 'Só página social');
  if (place.unclaimed) add(POINTS.unclaimed, 'Perfil por reclamar');
  const reviews = place.reviewsCount ?? 0;
  if (reviews < FEW_REVIEWS || (medianReviews > 0 && reviews < medianReviews * BELOW_MEDIAN_RATIO)) add(POINTS.fewReviews, `Poucas reviews (${reviews})`);
  if (typeof place.imagesCount === 'number' && place.imagesCount < FEW_PHOTOS) add(POINTS.fewPhotos, `Poucas fotos (${place.imagesCount})`);
  if (typeof place.rating === 'number' && reviews >= MIN_REVIEWS_FOR_RATING && place.rating < LOW_RATING) add(POINTS.lowRating, `Nota ${decimal(place.rating)}`);
  if ((place.bookingLinks ?? []).length > 0) add(POINTS.hasBooking, 'Já tem marcação no Google');
  if (place.temporarilyClosed) reasons.push({ label: 'Fechada temporariamente', tone: 'info' });
  return { score: Math.max(0, score), closed: false, reasons };
}

function uniquePlaces(items) {
  const seen = new Set();
  const places = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item?.placeId || item.isAdvertisement || seen.has(item.placeId)) continue;
    seen.add(item.placeId);
    places.push(item);
  }
  return places;
}

const byRank = (a, b) =>
  Number(a.closed) - Number(b.closed) ||
  (b.score ?? -1) - (a.score ?? -1) ||
  a.reviewsCount - b.reviewsCount ||
  a.title.localeCompare(b.title, 'pt');

/**
 * The area results, best leads first. Places that already have a sheet are kept but flagged.
 * @param {unknown} items raw Apify items
 * @param {{existing?: Map<string, string>}} [options] placeId -> id of the existing sheet
 */
export function rankDiscovery(items, { existing = new Map() } = {}) {
  const places = uniquePlaces(items).map(normalizePlace);
  const medianReviews = median(places.map((p) => p.reviewsCount ?? 0));
  return places
    .map((place) => ({
      placeId: place.placeId,
      title: place.title,
      address: place.address,
      phone: place.phone,
      rating: place.rating,
      reviewsCount: place.reviewsCount,
      website: place.website,
      websiteKind: classifyWebsiteUrl(place.website),
      ...scorePlace(place, { medianReviews }),
      existingBusinessId: existing.get(place.placeId) ?? null,
    }))
    .sort(byRank);
}

/** The items of the area search, without ads or repeats (also used as each sheet's competitors). */
export function cleanItems(items) {
  return uniquePlaces(items);
}
