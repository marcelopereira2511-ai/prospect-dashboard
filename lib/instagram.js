// Instagram: parsing handles typed or found on websites, and normalising the profile scraper output.

const DAY_MS = 86_400_000;
const RECENT_DAYS = 90;
const HANDLE = /^[a-z0-9._]{1,30}$/;
const NOT_PROFILES = new Set(['p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'tv', 'direct', 'about', 'legal']);
const MS_THRESHOLD = 1e12; // below this a unix timestamp is in seconds

const count = (value) => (Number.isFinite(value) ? value : null);

/**
 * Accepts "@name", "name", "instagram.com/name/" or a full URL, and returns the handle or null.
 * @param {unknown} input
 * @returns {string | null}
 */
export function parseInstagramHandle(input) {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (text === '') return null;

  if (/instagram\.com/i.test(text)) {
    try {
      const url = new URL(text.includes('://') ? text : `https://${text}`);
      if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return null;
      text = url.pathname.split('/').filter(Boolean)[0] ?? '';
    } catch {
      return null;
    }
  }

  const handle = text.replace(/^@/, '').toLowerCase();
  if (!HANDLE.test(handle) || NOT_PROFILES.has(handle)) return null;
  return handle;
}

function joinedAtOf(about) {
  const stamp = about?.date_joined_as_timestamp;
  if (!Number.isFinite(stamp)) return null;
  return new Date(stamp < MS_THRESHOLD ? stamp * 1000 : stamp).toISOString();
}

/**
 * @param {object | null | undefined} item one dataset item of apify/instagram-profile-scraper
 * @param {Date} [now]
 * @returns {object | null} null when the profile was not found
 */
export function normalizeInstagram(item, now = new Date()) {
  if (!item || typeof item !== 'object' || !item.username || item.error) return null;

  const posts = Array.isArray(item.latestPosts) ? item.latestPosts : [];
  const times = posts.map((post) => Date.parse(post?.timestamp)).filter(Number.isFinite);
  const likes = posts.map((post) => post?.likesCount).filter((n) => Number.isFinite(n) && n >= 0);
  const cutoff = now.getTime() - RECENT_DAYS * DAY_MS;

  return {
    handle: item.username,
    fullName: item.fullName ?? null,
    followers: count(item.followersCount),
    following: count(item.followsCount),
    postsCount: count(item.postsCount),
    isPrivate: item.private === true,
    verified: item.verified === true,
    isBusiness: item.isBusinessAccount === true,
    category: item.businessCategoryName ?? null,
    bio: item.biography ?? '',
    externalUrl: item.externalUrl || null,
    lastPostAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    postsLast90d: times.filter((t) => t >= cutoff).length,
    postsSampled: times.length,
    avgLikes: likes.length ? Math.round(likes.reduce((sum, n) => sum + n, 0) / likes.length) : null,
    joinedAt: joinedAtOf(item.about),
  };
}
