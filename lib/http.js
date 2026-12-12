// Small HTTP helpers shared by the server and the route modules.

export class HttpError extends Error {
  /** `details` (a list of problems) is sent to the page as `errors`. */
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Ficheiro demasiado grande.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Runs a database action. Our own HttpErrors pass through; anything else is logged and becomes
 * a 502 whose message is the advice from `explain`.
 */
export async function guard(action, explain) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error(error.message);
    throw new HttpError(502, explain(error));
  }
}

const MAX_JSON_BYTES = 2 * 1024 * 1024;

export async function readJson(req) {
  const raw = await readBody(req, MAX_JSON_BYTES);
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}
