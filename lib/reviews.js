// Summary of the latest Google reviews: activity, owner replies and unanswered complaints.

const DAY_MS = 86_400_000;
const RECENT_DAYS = 90;
const LOW_STAR_MAX = 3;

const round2 = (n) => Math.round(n * 100) / 100;

const hasOwnerReply = (review) =>
  typeof review.responseFromOwnerText === 'string' && review.responseFromOwnerText.trim() !== '';

/**
 * @param {unknown} items raw reviews from the Apify reviews scraper (newest first)
 * @param {{totalCount?: number, now?: Date}} [options] `totalCount` is the place's review count on Google
 */
export function summarizeReviews(items, { totalCount = 0, now = new Date() } = {}) {
  const reviews = (Array.isArray(items) ? items : []).filter((r) => r && typeof r === 'object');
  const times = reviews.map((r) => Date.parse(r.publishedAtDate)).filter(Number.isFinite);
  const cutoff = now.getTime() - RECENT_DAYS * DAY_MS;
  const replied = reviews.filter(hasOwnerReply).length;

  return {
    fetched: reviews.length,
    // Only when we fetched every review is the oldest one really "the first".
    complete: reviews.length > 0 && reviews.length >= totalCount,
    lastReviewAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    firstReviewAt: times.length ? new Date(Math.min(...times)).toISOString() : null,
    recent90d: times.filter((t) => t >= cutoff).length,
    ownerReplyRate: reviews.length ? round2(replied / reviews.length) : null,
    lowStarUnanswered: reviews.filter((r) => r.stars <= LOW_STAR_MAX && !hasOwnerReply(r)).length,
  };
}
