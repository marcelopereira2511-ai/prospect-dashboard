import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolveStaticPath, contentTypeFor } from './lib/static.js';
import { HttpError, sendJson, readBody, readJson } from './lib/http.js';
import { isUuid } from './lib/ids.js';
import {
  SOURCES,
  cleanSegments,
  mergeTranscript,
  formatTranscript,
  validateTracks,
} from './lib/transcript.js';
import {
  supabaseConfig,
  uploadAudio,
  insertRecording,
  listRecordings,
  explainSupabaseError,
  removeRecording,
} from './lib/supabase.js';
import { createDeps, reviewsLimitFrom } from './lib/services.js';
import { createDemoDeps } from './lib/demo.js';
import { createBusinessRoutes } from './lib/businessRoutes.js';
import { createCallRoutes } from './lib/callRoutes.js';
import { createScriptRoutes } from './lib/scriptRoutes.js';
import { createExportRoutes } from './lib/exportRoutes.js';
import { createDiscoveryRoutes } from './lib/discoveryRoutes.js';
import { loadScript } from './lib/scriptStore.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT ?? 3100);
const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // Whisper API limit
const MAX_OFFSET_SEC = 4 * 3600;
const MAX_DURATION_SEC = 4 * 3600;
const WHISPER_TIMEOUT_MS = 120_000;
const SESSION_ID = /^[a-z0-9-]{8,64}$/;
const MODES = new Set(['whatsapp', 'speaker']);
const RECORDING_PATH = /^\/api\/recordings\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);

const DEMO_MODE = process.env.DEMO_MODE === '1';
const researchDeps = DEMO_MODE ? createDemoDeps() : createDeps(process.env);
const businessRoutes = createBusinessRoutes({
  getSupabase: supabaseConfig,
  deps: researchDeps,
  reviewsLimit: reviewsLimitFrom(process.env),
  country: process.env.DEFAULT_COUNTRY?.trim() || undefined,
});
const callRoutes = createCallRoutes({ getSupabase: supabaseConfig });
const scriptRoutes = createScriptRoutes();
const exportRoutes = createExportRoutes({ getSupabase: supabaseConfig });
const discoveryRoutes = createDiscoveryRoutes({
  getSupabase: supabaseConfig,
  deps: researchDeps,
  reviewsLimit: reviewsLimitFrom(process.env),
  country: process.env.DEFAULT_COUNTRY?.trim() || undefined,
});

/** Blocks other websites from driving this local server (DNS rebinding / cross-site posts). */
function assertLocalRequest(req) {
  if (!ALLOWED_HOSTS.has(req.headers.host ?? '')) throw new HttpError(403, 'Host não permitido.');
  const { origin } = req.headers;
  if (origin && !ALLOWED_ORIGINS.has(origin)) throw new HttpError(403, 'Origem não permitida.');
}

async function transcribe(audio, mimeType, source, apiKey) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mimeType }), `${source}.webm`);
  form.append('model', 'whisper-1');
  form.append('language', 'pt');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');

  const upstream = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(WHISPER_TIMEOUT_MS),
  });
  if (!upstream.ok) {
    console.error('Whisper falhou:', upstream.status, (await upstream.text()).slice(0, 300));
    throw new HttpError(502, `A transcrição falhou (código ${upstream.status}).`);
  }
  return upstream.json();
}

function parseTranscribeQuery(url) {
  const source = url.searchParams.get('source') ?? '';
  const session = url.searchParams.get('session') ?? '';
  const offset = Number(url.searchParams.get('offset') ?? 0);
  if (!Object.hasOwn(SOURCES, source)) throw new HttpError(400, 'Fonte inválida.');
  if (!SESSION_ID.test(session)) throw new HttpError(400, 'Sessão inválida.');
  if (!Number.isFinite(offset) || offset < 0 || offset > MAX_OFFSET_SEC) {
    throw new HttpError(400, 'Desfasamento inválido.');
  }
  return { source, session, offset };
}

async function handleTranscribe(req, res, url) {
  const { source, session, offset } = parseTranscribeQuery(url);
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new HttpError(503, 'Falta OPENAI_API_KEY no ficheiro .env.');

  const audio = await readBody(req, MAX_AUDIO_BYTES);
  if (audio.length === 0) throw new HttpError(400, 'Áudio vazio.');
  const mimeType = req.headers['content-type'] ?? 'audio/webm';

  const cfg = supabaseConfig();
  const storagePath = `tests/${session}/${source}.webm`;
  const [whisper, upload] = await Promise.allSettled([
    transcribe(audio, mimeType, source, apiKey),
    cfg ? uploadAudio(cfg, storagePath, audio, 'audio/webm') : Promise.resolve(),
  ]);
  if (whisper.status === 'rejected') throw whisper.reason;

  const uploadFailed = upload.status === 'rejected';
  if (uploadFailed) console.error(upload.reason.message);
  sendJson(res, 200, {
    segments: cleanSegments(whisper.value.segments, offset),
    storagePath: cfg && !uploadFailed ? storagePath : null,
    storageError: uploadFailed ? explainSupabaseError(upload.reason) : null,
  });
}

function parseFinishBody(body) {
  const { session, mode, durationS } = body ?? {};
  if (!SESSION_ID.test(session ?? '')) throw new HttpError(400, 'Sessão inválida.');
  if (!MODES.has(mode)) throw new HttpError(400, 'Modo inválido.');
  if (!Number.isInteger(durationS) || durationS < 0 || durationS > MAX_DURATION_SEC) {
    throw new HttpError(400, 'Duração inválida.');
  }
  const businessId = body.businessId ?? null;
  if (businessId !== null && !isUuid(businessId)) throw new HttpError(400, 'Ficha inválida.');
  const callId = body.callId ?? null;
  if (callId !== null && !isUuid(callId)) throw new HttpError(400, 'Chamada inválida.');
  const checked = validateTracks(body.tracks);
  if (!checked.ok) throw new HttpError(400, checked.error);
  return { session, mode, durationS, businessId, callId, tracks: checked.tracks };
}

async function saveRecording(cfg, { session, mode, durationS, businessId, callId, tracks }, lines, text) {
  if (!cfg) return { saved: false, saveError: 'Supabase não está configurado.' };
  try {
    await insertRecording(cfg, {
      session_id: session,
      mode,
      duration_s: durationS,
      business_id: businessId,
      // Only sent when there is a call, so recordings keep working before phase3.sql is run.
      ...(callId && { call_id: callId }),
      tracks: tracks.map(({ source, storagePath }) => ({ source, path: storagePath })),
      transcript: lines,
      text,
    });
    return { saved: true, saveError: null };
  } catch (error) {
    console.error(error.message);
    return { saved: false, saveError: explainSupabaseError(error) };
  }
}

async function handleFinish(req, res) {
  const parsed = parseFinishBody(await readJson(req));
  const lines = mergeTranscript(parsed.tracks);
  const text = formatTranscript(lines);
  const outcome = await saveRecording(supabaseConfig(), parsed, lines, text);
  sendJson(res, 200, { lines, text, ...outcome });
}

async function handleList(res, url) {
  const businessId = url.searchParams.get('business');
  if (businessId !== null && !isUuid(businessId)) throw new HttpError(400, 'Ficha inválida.');
  const cfg = supabaseConfig();
  if (!cfg) return sendJson(res, 200, { recordings: [] });
  try {
    return sendJson(res, 200, { recordings: await listRecordings(cfg, { businessId }) });
  } catch (error) {
    console.error(error.message);
    throw new HttpError(502, explainSupabaseError(error));
  }
}

async function handleDelete(res, id) {
  const cfg = supabaseConfig();
  if (!cfg) throw new HttpError(503, 'Supabase não está configurado.');
  let outcome;
  try {
    outcome = await removeRecording(cfg, id);
  } catch (error) {
    console.error(error.message);
    throw new HttpError(502, explainSupabaseError(error));
  }
  if (outcome === 'not_found') throw new HttpError(404, 'Esta gravação já não existe.');
  sendJson(res, 200, { deleted: true });
}

async function serveStatic(res, pathname) {
  const file = resolveStaticPath(PUBLIC_DIR, pathname);
  const type = file && contentTypeFor(file);
  if (!file || !type) throw new HttpError(404, 'Não encontrado.');
  try {
    const content = await readFile(file);
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(content);
  } catch {
    throw new HttpError(404, 'Não encontrado.');
  }
}

async function route(req, res) {
  assertLocalRequest(req);
  const url = new URL(req.url, `http://${HOST}`);
  const { pathname } = url;
  const { method } = req;

  if (method === 'GET' && pathname === '/api/config') {
    return sendJson(res, 200, {
      whisper: Boolean(process.env.OPENAI_API_KEY),
      supabase: Boolean(supabaseConfig()),
      apify: Boolean(researchDeps.runMaps),
      firecrawl: Boolean(researchDeps.scrapeWebsite),
      demo: DEMO_MODE,
    });
  }
  if (await exportRoutes(req, res, url)) return undefined;
  if (await discoveryRoutes(req, res, url)) return undefined;
  if (await businessRoutes(req, res, url)) return undefined;
  if (await callRoutes(req, res, url)) return undefined;
  if (await scriptRoutes(req, res, url)) return undefined;
  if (method === 'GET' && pathname === '/api/recordings') return handleList(res, url);
  const recordingId = pathname.match(RECORDING_PATH)?.[1];
  if (method === 'DELETE' && recordingId) return handleDelete(res, recordingId);
  if (method === 'POST' && pathname === '/api/transcribe') return handleTranscribe(req, res, url);
  if (method === 'POST' && pathname === '/api/finish') return handleFinish(req, res);
  if (method === 'GET' && !pathname.startsWith('/api/')) return serveStatic(res, pathname);
  throw new HttpError(404, 'Não encontrado.');
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (error) {
    const known = error instanceof HttpError;
    if (!known) console.error(error);
    if (!res.headersSent) {
      sendJson(res, known ? error.status : 500, {
        error: known ? error.message : 'Erro interno do servidor.',
        ...(known && error.details && { errors: error.details }),
      });
    }
  }
});

server.listen(PORT, HOST, () => {
  const ok = (flag) => (flag ? 'configurado' : 'FALTA no .env');
  console.log(`A correr em http://localhost:${PORT}`);
  console.log(`  Whisper (OPENAI_API_KEY): ${ok(process.env.OPENAI_API_KEY)}`);
  console.log(`  Supabase: ${ok(supabaseConfig())}`);
  console.log(`  Apify (APIFY_TOKEN): ${ok(researchDeps.runMaps)}`);
  console.log(`  Firecrawl (FIRECRAWL_API_KEY): ${ok(researchDeps.scrapeWebsite)}`);
  if (DEMO_MODE) console.log('  MODO DEMONSTRAÇÃO: os dados das pesquisas são fictícios.');
  loadScript()
    .then((script) => console.log(`  Script de chamada: ${script.version}`))
    .catch((error) => console.error(`  ${error.message}`));
});
