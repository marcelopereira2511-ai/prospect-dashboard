import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSegments,
  mergeTranscript,
  formatTime,
  formatTranscript,
  validateTracks,
} from './transcript.js';

test('cleanSegments removes empty text and applies the offset', () => {
  const result = cleanSegments(
    [
      { start: 0, end: 2, text: ' Olá, bom dia. ' },
      { start: 2, end: 3, text: '   ' },
    ],
    1.5,
  );
  assert.deepEqual(result, [{ start: 1.5, end: 3.5, text: 'Olá, bom dia.' }]);
});

test('cleanSegments drops likely hallucinations on silence', () => {
  const result = cleanSegments([
    { start: 0, end: 2, text: 'Obrigado.', no_speech_prob: 0.9, avg_logprob: -1.6 },
    { start: 2, end: 4, text: 'Tenho uma barbearia.', no_speech_prob: 0.05, avg_logprob: -0.3 },
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].text, 'Tenho uma barbearia.');
});

test('cleanSegments keeps segments when the confidence fields are missing', () => {
  assert.equal(cleanSegments([{ start: 0, end: 1, text: 'Sim.' }]).length, 1);
});

test('cleanSegments returns an empty list for invalid input', () => {
  assert.deepEqual(cleanSegments(undefined), []);
});

test('mergeTranscript orders both tracks by start time and labels the speaker', () => {
  const lines = mergeTranscript([
    { source: 'system', segments: [{ start: 5, end: 8, text: 'Estou a ouvir.' }] },
    {
      source: 'mic',
      segments: [
        { start: 0, end: 4, text: 'Boa tarde.' },
        { start: 9, end: 11, text: 'Obrigado.' },
      ],
    },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.speaker, l.text]),
    [
      ['Tu', 'Boa tarde.'],
      ['Cliente', 'Estou a ouvir.'],
      ['Tu', 'Obrigado.'],
    ],
  );
});

test('mergeTranscript does not mutate its input', () => {
  const segments = [{ start: 0, end: 1, text: 'Olá.' }];
  mergeTranscript([{ source: 'mic', segments }]);
  assert.deepEqual(segments, [{ start: 0, end: 1, text: 'Olá.' }]);
});

test('formatTime pads minutes and seconds', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(65.9), '01:05');
  assert.equal(formatTime(-3), '00:00');
});

test('formatTranscript renders one line per segment', () => {
  const text = formatTranscript([
    { start: 3, end: 5, speaker: 'Tu', text: 'Olá.' },
    { start: 70, end: 72, speaker: 'Cliente', text: 'Diga.' },
  ]);
  assert.equal(text, '[00:03] Tu: Olá.\n[01:10] Cliente: Diga.');
});

test('validateTracks accepts well-formed tracks and strips unknown fields', () => {
  const result = validateTracks([
    {
      source: 'mic',
      storagePath: 'tests/abc-12345678/mic.webm',
      extra: 'ignored',
      segments: [{ start: 0, end: 1, text: 'Olá.', other: 1 }],
    },
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.tracks, [
    {
      source: 'mic',
      storagePath: 'tests/abc-12345678/mic.webm',
      segments: [{ start: 0, end: 1, text: 'Olá.' }],
    },
  ]);
});

test('validateTracks rejects unknown sources, bad segments and bad paths', () => {
  assert.equal(validateTracks([]).ok, false);
  assert.equal(validateTracks('x').ok, false);
  assert.equal(validateTracks([{ source: 'other', segments: [] }]).ok, false);
  assert.equal(
    validateTracks([{ source: 'mic', segments: [{ start: 'a', end: 1, text: 'x' }] }]).ok,
    false,
  );
  assert.equal(
    validateTracks([{ source: 'mic', storagePath: '../../etc/passwd', segments: [] }]).ok,
    false,
  );
});
