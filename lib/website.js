// Website analysis from a Firecrawl scrape: is there a real site, can clients book, are prices shown.
import { parseInstagramHandle } from './instagram.js';
import { findBookingProvider } from '../public/booking.js';

export { findBookingProvider };

const SOCIAL_ONLY_HOSTS = [
  'facebook.com', 'fb.com', 'instagram.com', 'linktr.ee', 'linktree.com', 'tiktok.com',
  'wa.me', 'whatsapp.com', 'business.site', 'beacons.ai', 'bio.link', 'taplink.cc',
];

const BOOKING_WORDS = /\b(marcar|marcacao|marcacoes|agendar|agendamento|reservar|reserva online|book now|book online|booking)\b/;
const PRICE = /(\d+(?:[.,]\d+)?\s?€|€\s?\d+)/;
const PRICE_WORDS = /\b(precos?|tabela de precos|price list|prices)\b/;
const OK_STATUS_MIN = 200;
const OK_STATUS_MAX = 399;

const stripAccents = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '');

function hostOf(url) {
  try {
    return new URL(url.includes('://') ? url : `https://${url}`).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** "none" without a URL, "social" for Facebook/Linktree-style pages, "own" for a real site. */
export function classifyWebsiteUrl(url) {
  if (typeof url !== 'string' || url.trim() === '') return 'none';
  const host = hostOf(url.trim());
  if (!host) return 'none';
  return SOCIAL_ONLY_HOSTS.some((social) => host === social || host.endsWith(`.${social}`)) ? 'social' : 'own';
}

const instagramHandleIn = (links) =>
  links.map((link) => (/instagram\.com/i.test(link) ? parseInstagramHandle(link) : null)).find(Boolean) ?? null;

/**
 * @param {{url: string|null, markdown?: string, links?: string[], statusCode?: number|null}} page
 */
export function analyzeWebsite({ url, markdown = '', links = [], statusCode = null }) {
  const kind = classifyWebsiteUrl(url);
  const linkList = Array.isArray(links) ? links.filter((l) => typeof l === 'string') : [];
  const text = stripAccents(String(markdown).toLowerCase());
  const bookingProvider = findBookingProvider(`${linkList.join(' ')} ${text}`);

  return {
    kind,
    url: kind === 'none' ? null : url,
    statusCode,
    reachable: statusCode === null ? null : statusCode >= OK_STATUS_MIN && statusCode <= OK_STATUS_MAX,
    https: typeof url === 'string' && url.startsWith('https://'),
    bookingProvider,
    hasBooking: Boolean(bookingProvider) || BOOKING_WORDS.test(text),
    hasPrices: PRICE.test(text) || PRICE_WORDS.test(text),
    hasWhatsapp: linkList.some((link) => /wa\.me|api\.whatsapp\.com|whatsapp\.com/i.test(link)),
    instagramHandle: instagramHandleIn(linkList),
    textLength: text.length,
  };
}
