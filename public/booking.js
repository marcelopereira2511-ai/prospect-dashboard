// Booking platforms recognised in links and page text. Shared by the server (website analysis,
// diagnosis) and the browser (call sheet), so both always agree on what counts as a platform.

// [text found in a link or page, platform name]
const BOOKING_PROVIDERS = [
  ['booksy', 'Booksy'], ['fresha', 'Fresha'], ['noona.', 'Noona'], ['buk.pt', 'Buk'],
  ['treatwell', 'Treatwell'], ['setmore', 'Setmore'], ['calendly', 'Calendly'], ['simplybook', 'SimplyBook'],
  ['trafft', 'Trafft'], ['appointy', 'Appointy'], ['acuityscheduling', 'Acuity'], ['reservio', 'Reservio'],
  ['planity', 'Planity'], ['bookio', 'Bookio'], ['square.site', 'Square'], ['squareup.com', 'Square'],
  ['vagaro', 'Vagaro'], ['glossgenius', 'GlossGenius'],
];

/** Name of the booking platform mentioned in a URL or text, or null. */
export function findBookingProvider(text) {
  if (typeof text !== 'string') return null;
  const haystack = text.toLowerCase();
  return BOOKING_PROVIDERS.find(([needle]) => haystack.includes(needle))?.[1] ?? null;
}
