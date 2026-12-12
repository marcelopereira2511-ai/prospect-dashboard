// Area searches kept in memory for a while, so the chosen places can be turned into sheets
// without running Google Maps again. A server restart forgets them: just search again.
import { randomUUID } from 'node:crypto';

const TTL_MS = 2 * 60 * 60_000;
const MAX_ENTRIES = 10;

/**
 * @param {{now?: () => number, newId?: () => string}} [options]
 */
export function createDiscoveryStore({ now = () => Date.now(), newId = () => randomUUID() } = {}) {
  const entries = new Map();

  const prune = () => {
    for (const [id, entry] of entries) {
      if (now() - entry.createdAt > TTL_MS) entries.delete(id);
    }
    while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
  };

  return {
    /** @returns {string} the id of the saved search */
    save({ city, term, items, results }) {
      const id = newId();
      entries.set(id, {
        id,
        createdAt: now(),
        city,
        term,
        items: new Map(items.map((item) => [item.placeId, item])),
        results,
        jobs: new Map(),
      });
      prune();
      return id;
    },
    /** @returns {object | null} null when unknown or expired */
    get(id) {
      prune();
      return entries.get(id) ?? null;
    },
    /** Replaces the status of one chosen place (queued, running, done, failed). */
    setJob(id, placeId, job) {
      const entry = entries.get(id);
      if (entry) entry.jobs.set(placeId, { ...(entry.jobs.get(placeId) ?? {}), ...job });
    },
  };
}
