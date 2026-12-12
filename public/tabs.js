// Which tab of the call sheet the URL asks for (#ficha or #chamada).

export const TABS = Object.freeze(['ficha', 'chamada']);
export const DEFAULT_TAB = 'ficha';

/** "#chamada" -> "chamada". Anything unknown (or no hash) opens the default tab. */
export function tabFromHash(hash) {
  const name = String(hash ?? '').replace(/^#/, '').trim().toLowerCase();
  return TABS.includes(name) ? name : DEFAULT_TAB;
}
