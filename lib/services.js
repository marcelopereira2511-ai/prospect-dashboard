// Wires the research steps to the real services, with friendly error messages.
import { runActor, ApifyError, explainApifyError } from './apify.js';
import { scrapePage, explainFirecrawlError } from './firecrawl.js';

const MAPS_ACTOR = 'compass/crawler-google-places';
const REVIEWS_ACTOR = 'compass/Google-Maps-Reviews-Scraper';
const INSTAGRAM_ACTOR = 'apify/instagram-profile-scraper';
const DEFAULT_REVIEWS_LIMIT = 50;
const RETRY_WITHOUT_ABOUT = new Set([400, 403]);

/** Logs the technical error and rethrows one whose message is advice for the user. */
function friendly(label, explain, fn) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (error) {
      console.error(`${label}: ${error.message}`);
      throw Object.assign(new Error(explain(error)), { pageUnreachable: error.pageUnreachable === true });
    }
  };
}

/** The "about" add-on (account creation date) is optional: if Apify refuses it, ask for the plain profile. */
async function fetchInstagramProfile(handle, token) {
  try {
    const items = await runActor(INSTAGRAM_ACTOR, { usernames: [handle], includeAboutSection: true }, { token });
    return items[0] ?? null;
  } catch (error) {
    if (!(error instanceof ApifyError) || !RETRY_WITHOUT_ABOUT.has(error.status)) throw error;
    const items = await runActor(INSTAGRAM_ACTOR, { usernames: [handle] }, { token });
    return items[0] ?? null;
  }
}

/**
 * Only the steps whose key is configured are returned; the pipeline skips the others.
 * @param {Record<string, string | undefined>} [env]
 */
export function createDeps(env = process.env) {
  const token = env.APIFY_TOKEN?.trim();
  const firecrawlKey = env.FIRECRAWL_API_KEY?.trim();
  const deps = {};

  if (token) {
    deps.runMaps = friendly('Google Maps', explainApifyError, (input) => runActor(MAPS_ACTOR, input, { token }));
    deps.runReviews = friendly('Reviews', explainApifyError, ({ placeId, limit }) =>
      runActor(
        REVIEWS_ACTOR,
        { placeIds: [placeId], maxReviews: limit, reviewsSort: 'newest', language: 'pt-PT', reviewsOrigin: 'google', personalData: false },
        { token },
      ),
    );
    deps.runInstagram = friendly('Instagram', explainApifyError, (handle) => fetchInstagramProfile(handle, token));
  }
  if (firecrawlKey) {
    deps.scrapeWebsite = friendly('Website', explainFirecrawlError, (url) => scrapePage(url, { apiKey: firecrawlKey }));
  }
  return deps;
}

/** REVIEWS_LIMIT in the .env: how many reviews to read per search (0 turns it off). */
export function reviewsLimitFrom(env = process.env) {
  const value = Number(env.REVIEWS_LIMIT ?? DEFAULT_REVIEWS_LIMIT);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : DEFAULT_REVIEWS_LIMIT;
}
