// Apify client: runs an Actor and waits for its dataset items in a single request.

const API = 'https://api.apify.com/v2';
const DEFAULT_TIMEOUT_SEC = 240;
const NETWORK_MARGIN_SEC = 30;

export class ApifyError extends Error {
  constructor(status, detail) {
    super(`Apify respondeu ${status}: ${String(detail).slice(0, 300)}`);
    this.status = status;
    this.detail = String(detail);
  }
}

/**
 * Short Portuguese hint about what to fix. Never includes the raw response.
 * @param {unknown} error
 */
export function explainApifyError(error) {
  if (error instanceof ApifyError) {
    if (error.status === 401 || error.status === 403) return 'O Apify recusou o token. Confirma APIFY_TOKEN no .env.';
    if (error.status === 402) return 'Sem crédito no Apify. Vê o saldo em console.apify.com/billing.';
    if (error.status === 408) return 'O Apify demorou demasiado a responder. Tenta outra vez.';
    if (error.status === 429) return 'Demasiados pedidos ao Apify. Espera um minuto e tenta outra vez.';
    return `O Apify respondeu com erro (código ${error.status}). Vê o terminal para o detalhe.`;
  }
  if (error?.name === 'TimeoutError') return 'O Apify demorou demasiado a responder. Tenta outra vez.';
  return 'Não consegui contactar o Apify. Confirma a ligação à internet.';
}

/**
 * Runs an Actor with the given input and returns its dataset items.
 * @param {string} actorId e.g. "compass/crawler-google-places"
 * @param {object} input
 * @param {{token: string, timeoutSec?: number}} options
 * @returns {Promise<object[]>}
 */
export async function runActor(actorId, input, { token, timeoutSec = DEFAULT_TIMEOUT_SEC }) {
  const path = `${API}/acts/${actorId.replace('/', '~')}/run-sync-get-dataset-items?timeout=${timeoutSec}`;
  const response = await fetch(path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout((timeoutSec + NETWORK_MARGIN_SEC) * 1000),
  });
  if (!response.ok) throw new ApifyError(response.status, await response.text().catch(() => ''));
  const items = await response.json();
  return Array.isArray(items) ? items : [];
}
