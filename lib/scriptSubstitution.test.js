// Regression: on the real script, every [field] is always replaced by its value or marked as missing.
// A field must never reach the page as literal text such as "[dor]".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScript } from './scriptStore.js';
import { TEMPLATE_FIELDS, fillTemplate, stepBlocks, objectionBlocks } from '../public/call-script.js';

const script = await loadScript('v1');
const LITERAL_FIELD = /\[[^\]\n]+\]/;
const FLAG_SETS = [
  { lembretes: false, dominioIncluido: false, duasHoras: true, umaHora: false, semIntervalo: false },
  { lembretes: true, dominioIncluido: true, duasHoras: false, umaHora: true, semIntervalo: false },
  { lembretes: false, dominioIncluido: true, duasHoras: false, umaHora: false, semIntervalo: true },
];

/** Every line the call tab can show, for every branch and combination of flags. */
function allLines() {
  const lines = [];
  for (const flags of FLAG_SETS) {
    for (const step of script.steps) {
      for (const branch of ['sem', 'com']) {
        for (const block of stepBlocks(step, { branch, flags })) {
          lines.push(...[block.text, block.label, ...(block.items ?? [])].filter(Boolean).map((text) => ({ where: `${step.id}/${branch}`, text })));
        }
      }
    }
    for (const objection of script.objections) {
      for (const block of objectionBlocks(objection, flags)) lines.push({ where: `objeção ${objection.id}`, text: block.text });
    }
  }
  return lines;
}

const FULL = Object.fromEntries(TEMPLATE_FIELDS.map((field) => [field, `valor de ${field}`]));

test('with every value filled in, no line keeps a [field]', () => {
  for (const { where, text } of allLines()) {
    const segments = fillTemplate(text, FULL);
    assert.ok(segments.every((s) => !s.missing), `${where}: "${text}"`);
    assert.ok(segments.every((s) => s.text === undefined || !LITERAL_FIELD.test(s.text)), `${where}: "${text}"`);
  }
});

test('with every value empty, each field is marked missing and never left as literal text', () => {
  for (const { where, text } of allLines()) {
    const segments = fillTemplate(text, {});
    assert.ok(segments.every((s) => s.text === undefined || !LITERAL_FIELD.test(s.text)), `${where}: "${text}"`);
    assert.ok(segments.filter((s) => s.field).every((s) => s.missing), `${where}: "${text}"`);
  }
});

test('step 4 shows the pain in his words, and marks it missing when the field is empty or blank', () => {
  const [line] = stepBlocks(script.steps.find((s) => s.id === 'dor'), { branch: 'sem', flags: {} });
  assert.deepEqual(fillTemplate(line.text, { dor: 'perde marcações quando está a cortar' }), [
    { text: 'Se percebi bem, ' },
    { field: 'dor', value: 'perde marcações quando está a cortar' },
    { text: '. É isso?' },
  ]);
  for (const empty of ['', '   ', undefined]) {
    assert.deepEqual(fillTemplate(line.text, { dor: empty })[1], { field: 'dor', missing: true });
  }
});
