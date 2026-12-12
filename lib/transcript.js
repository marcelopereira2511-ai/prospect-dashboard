// Pure helpers to clean, merge and validate Whisper segments. No I/O here, so they are easy to test.

const MAX_NO_SPEECH_PROB = 0.6;
const MIN_AVG_LOGPROB = -1;
const MAX_SEGMENTS_PER_TRACK = 5000;
const MAX_SEGMENT_TEXT = 2000;
const MAX_TRACKS = 2;
const STORAGE_PATH = /^tests\/[a-z0-9-]{8,64}\/(system|mic|mix)\.webm$/;

/** Who is speaking on each recorded track. */
export const SOURCES = Object.freeze({
  system: 'Cliente',
  mic: 'Tu',
  mix: 'Conversa',
});

/**
 * Audio paths stored on a recording row, keeping only the ones this app could have created.
 * @param {unknown} tracks the `tracks` column: [{source, path}]
 * @returns {string[]}
 */
export function storagePathsOf(tracks) {
  if (!Array.isArray(tracks)) return [];
  return tracks.map((t) => t?.path).filter((p) => typeof p === 'string' && STORAGE_PATH.test(p));
}

const round = (n) => Math.round(n * 100) / 100;

/**
 * Drops empty segments and likely Whisper hallucinations on silence,
 * and shifts timestamps by the track's start offset.
 * @param {unknown} segments
 * @param {number} [offsetSec]
 * @returns {{start: number, end: number, text: string}[]}
 */
export function cleanSegments(segments, offsetSec = 0) {
  if (!Array.isArray(segments)) return [];
  return segments
    .filter((s) => typeof s?.text === 'string' && s.text.trim() !== '')
    .filter((s) => !(s.no_speech_prob > MAX_NO_SPEECH_PROB && s.avg_logprob < MIN_AVG_LOGPROB))
    .map((s) => ({
      start: round(s.start + offsetSec),
      end: round(s.end + offsetSec),
      text: s.text.trim(),
    }));
}

/**
 * Interleaves the segments of all tracks by time and labels the speaker.
 * @param {{source: string, segments: {start: number, end: number, text: string}[]}[]} tracks
 */
export function mergeTranscript(tracks) {
  return tracks
    .flatMap(({ source, segments }) =>
      segments.map((segment) => ({ ...segment, source, speaker: SOURCES[source] })),
    )
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/** @param {number} seconds */
export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/** @param {{start: number, speaker: string, text: string}[]} lines */
export function formatTranscript(lines) {
  return lines.map((l) => `[${formatTime(l.start)}] ${l.speaker}: ${l.text}`).join('\n');
}

function validSegment(s) {
  return (
    s !== null &&
    typeof s === 'object' &&
    Number.isFinite(s.start) &&
    Number.isFinite(s.end) &&
    typeof s.text === 'string' &&
    s.text.length <= MAX_SEGMENT_TEXT
  );
}

/**
 * Validates untrusted track data coming from the browser and keeps only known fields.
 * @param {unknown} tracks
 * @returns {{ok: true, tracks: {source: string, storagePath: string|null, segments: object[]}[]} | {ok: false, error: string}}
 */
export function validateTracks(tracks) {
  if (!Array.isArray(tracks) || tracks.length < 1 || tracks.length > MAX_TRACKS) {
    return { ok: false, error: 'Pistas inválidas.' };
  }
  const clean = [];
  for (const track of tracks) {
    if (!track || !Object.hasOwn(SOURCES, track.source)) {
      return { ok: false, error: 'Fonte de áudio desconhecida.' };
    }
    const { segments, storagePath } = track;
    if (!Array.isArray(segments) || segments.length > MAX_SEGMENTS_PER_TRACK) {
      return { ok: false, error: 'Segmentos inválidos.' };
    }
    if (!segments.every(validSegment)) {
      return { ok: false, error: 'Segmento mal formado.' };
    }
    if (storagePath != null && !STORAGE_PATH.test(storagePath)) {
      return { ok: false, error: 'Caminho de ficheiro inválido.' };
    }
    clean.push({
      source: track.source,
      storagePath: storagePath ?? null,
      segments: segments.map(({ start, end, text }) => ({ start, end, text })),
    });
  }
  return { ok: true, tracks: clean };
}
