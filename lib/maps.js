// Google Maps data: building the Apify input, picking the right place and normalising it.
// Pure functions only, so they can be tested without network access.

const COMPETITOR_SEARCH = 'barbearia';
const DEFAULT_COUNTRY = 'Portugal';
const DEFAULT_PER_SEARCH = 5;
const MAX_CANDIDATES = 4;
const LOW_CONFIDENCE_BELOW = 0.5;
const MAX_COMPETITORS = 5;

const GENERIC_WORDS = new Set([
  'barbearia', 'barbeiro', 'barbeiros', 'barber', 'barbers', 'barbershop', 'shop',
  'salao', 'salon', 'cabeleireiro', 'the', 'de', 'do', 'da', 'dos', 'das', 'e', 'and', 'by',
]);

const round1 = (n) => Math.round(n * 10) / 10;
const stripAccents = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '');
const normalizeText = (text) => stripAccents(String(text ?? '').toLowerCase()).trim();

/** "Braga" becomes "Braga, Portugal". A city that already has a comma is left alone. */
export function buildLocation(city, country = DEFAULT_COUNTRY) {
  const trimmed = city.trim();
  return trimmed.includes(',') ? trimmed : `${trimmed}, ${country}`;
}

/**
 * One Apify run: the barbershop by name, plus the neighbourhood competitors.
 * @param {{name: string, city: string}} query
 */
export function buildMapsInput({ name, city }, { country = DEFAULT_COUNTRY, perSearch = DEFAULT_PER_SEARCH } = {}) {
  return {
    searchStringsArray: [name.trim(), COMPETITOR_SEARCH],
    locationQuery: buildLocation(city, country),
    maxCrawledPlacesPerSearch: perSearch,
    language: 'pt-PT',
  };
}

function nameTokens(text) {
  const all = normalizeText(text).split(/[^a-z0-9]+/).filter(Boolean);
  const meaningful = all.filter((token) => !GENERIC_WORDS.has(token));
  return new Set(meaningful.length > 0 ? meaningful : all);
}

/** 0 to 1: how much of the searched name shows up in a place title, ignoring generic words. */
export function nameSimilarity(searched, title) {
  const a = nameTokens(searched);
  const b = nameTokens(title);
  if (a.size === 0 || b.size === 0) return 0;
  const shared = [...a].filter((token) => b.has(token)).length;
  const recall = shared / a.size;
  const jaccard = shared / (a.size + b.size - shared);
  return Math.round((0.7 * recall + 0.3 * jaccard) * 100) / 100;
}

/**
 * Picks the place that best matches the searched name.
 * @returns {{item: object, score: number, confidence: 'high'|'low', candidates: object[]} | null}
 */
export function pickTarget(items, name) {
  const wanted = normalizeText(name);
  const ranked = (Array.isArray(items) ? items : [])
    .filter((item) => item?.placeId && !item.isAdvertisement && normalizeText(item.searchString) === wanted)
    .map((item) => ({ item, score: nameSimilarity(name, item.title) }))
    .sort((a, b) => b.score - a.score || (b.item.reviewsCount ?? 0) - (a.item.reviewsCount ?? 0));
  if (ranked.length === 0) return null;

  const [best] = ranked;
  return {
    item: best.item,
    score: best.score,
    confidence: best.score >= LOW_CONFIDENCE_BELOW ? 'high' : 'low',
    candidates: ranked.slice(0, MAX_CANDIDATES).map(({ item, score }) => ({
      placeId: item.placeId,
      title: item.title ?? '',
      address: item.address ?? '',
      reviewsCount: item.reviewsCount ?? 0,
      score,
    })),
  };
}

const bookingLinksOf = (item) =>
  [...(item.bookingLinks ?? []), item.reserveTableUrl]
    .map((link) => (typeof link === 'string' ? link : link?.url))
    .filter((link) => typeof link === 'string' && link !== '');

function distributionOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    5: raw.fiveStar ?? 0,
    4: raw.fourStar ?? 0,
    3: raw.threeStar ?? 0,
    2: raw.twoStar ?? 0,
    1: raw.oneStar ?? 0,
  };
}

/** Keeps only the fields the call sheet uses. */
export function normalizePlace(item) {
  return {
    placeId: item.placeId,
    title: item.title ?? '',
    address: item.address ?? '',
    neighborhood: item.neighborhood ?? null,
    city: item.city ?? null,
    phone: item.phone || null,
    website: item.website || null,
    mapsUrl: item.url ?? null,
    category: item.categoryName ?? null,
    rating: typeof item.totalScore === 'number' ? item.totalScore : null,
    reviewsCount: item.reviewsCount ?? 0,
    distribution: distributionOf(item.reviewsDistribution),
    imagesCount: typeof item.imagesCount === 'number' ? item.imagesCount : null,
    openingHours: Array.isArray(item.openingHours) ? item.openingHours : [],
    priceLevel: item.price ?? null,
    unclaimed: item.claimThisBusiness === true,
    permanentlyClosed: item.permanentlyClosed === true,
    temporarilyClosed: item.temporarilyClosed === true,
    bookingLinks: bookingLinksOf(item),
  };
}

/**
 * The neighbourhood competitors, busiest first, without the target itself.
 * `anySearch`: the items all come from an area search, so the search term does not matter.
 */
export function normalizeCompetitors(items, targetPlaceId, { anySearch = false } = {}) {
  return (Array.isArray(items) ? items : [])
    .filter(
      (item) =>
        item?.placeId &&
        item.placeId !== targetPlaceId &&
        !item.isAdvertisement &&
        (anySearch || normalizeText(item.searchString) === COMPETITOR_SEARCH),
    )
    .map((item) => ({
      placeId: item.placeId,
      title: item.title ?? '',
      rating: typeof item.totalScore === 'number' ? item.totalScore : null,
      reviewsCount: item.reviewsCount ?? 0,
      hasWebsite: Boolean(item.website),
    }))
    .sort((a, b) => b.reviewsCount - a.reviewsCount)
    .slice(0, MAX_COMPETITORS);
}

/** Median of reviews and average rating of the competitors, or null without competitors. */
export function summarizeCompetitors(competitors) {
  if (!Array.isArray(competitors) || competitors.length === 0) return null;
  const counts = competitors.map((c) => c.reviewsCount).sort((a, b) => a - b);
  const middle = Math.floor(counts.length / 2);
  const medianReviews = counts.length % 2 ? counts[middle] : Math.round((counts[middle - 1] + counts[middle]) / 2);
  const rated = competitors.filter((c) => typeof c.rating === 'number');
  return {
    count: competitors.length,
    medianReviews,
    avgRating: rated.length ? round1(rated.reduce((sum, c) => sum + c.rating, 0) / rated.length) : null,
    withWebsite: competitors.filter((c) => c.hasWebsite).length,
  };
}
