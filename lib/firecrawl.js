// Firecrawl client: scrapes one page and returns its text and links.

const API = 'https://api.firecrawl.dev/v2';
const DEFAULT_TIMEOUT_MS = 45_000;
const NETWORK_MARGIN_MS = 15_000;
const SERVICE_PROBLEM_STATUSES = new Set([401, 402, 403, 429]);

export class FirecrawlError extends Error {
  constructor(status, detail) {
    super(`Firecrawl respondeu ${status}: ${String(detail).slice(0, 300)}`);
    this.status = status;
    this.detail = String(detail);
    // Anything that is not an account/quota problem means the page itself could not be opened.
    this.pageUnreachable = !SERVICE_PROBLEM_STATUSES.has(status);
  }
}

/** @param {unknown} error */
export function explainFirecrawlError(error) {
  if (error instanceof FirecrawlError) {
    if (error.status === 401 || error.status === 403) return 'O Firecrawl recusou a chave. Confirma FIRECRAWL_API_KEY no .env.';
    if (error.status === 402) return 'Sem créditos no Firecrawl. Vê o plano em firecrawl.dev.';
    if (error.status === 429) return 'Demasiados pedidos ao Firecrawl. Espera um minuto e tenta outra vez.';
    return `O Firecrawl não conseguiu abrir a página (código ${error.status}).`;
  }
  if (error?.name === 'TimeoutError') return 'O Firecrawl demorou demasiado a responder.';
  return 'Não consegui contactar o Firecrawl. Confirma a ligação à internet.';
}

/**
 * Scrapes a page, including header and footer links (where booking and Instagram links usually are).
 * @param {string} url
 * @param {{apiKey: string, timeoutMs?: number}} options
 * @returns {Promise<{markdown: string, links: string[], statusCode: number | null}>}
 */
export async function scrapePage(url, { apiKey, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const response = await fetch(`${API}/scrape`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      formats: ['markdown', 'links'],
      onlyMainContent: false,
      timeout: timeoutMs,
      location: { country: 'PT', languages: ['pt'] },
    }),
    signal: AbortSignal.timeout(timeoutMs + NETWORK_MARGIN_MS),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) throw new FirecrawlError(response.status, payload?.error ?? '');

  const data = payload.data ?? {};
  return {
    markdown: data.markdown ?? '',
    links: Array.isArray(data.links) ? data.links : [],
    statusCode: data.metadata?.statusCode ?? null,
  };
}
