import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePath, getIn, setIn, addLine, removeLine, moveLine, itemsFromText, changeLineType, setWhen, insertToken, isDirty,
} from '../public/script-draft.js';

const draft = () => ({
  steps: [
    { id: 'abertura', title: 'Abertura', blocks: [{ type: 'say', text: 'A' }, { type: 'say', text: 'B' }, { type: 'cue', text: 'C' }] },
    { id: 'descobrir', title: 'Descobrir', branches: { sem: [{ type: 'list', items: ['1', '2'] }], com: [] } },
  ],
});
const LINES = ['steps', 0, 'blocks'];

test('parsePath turns numbers into indexes', () => {
  assert.deepEqual(parsePath('steps.1.branches.sem.0.items'), ['steps', 1, 'branches', 'sem', 0, 'items']);
});

test('setIn returns a copy and never changes the original', () => {
  const original = draft();
  const edited = setIn(original, parsePath('steps.0.blocks.1.text'), 'Novo');
  assert.equal(getIn(edited, parsePath('steps.0.blocks.1.text')), 'Novo');
  assert.equal(original.steps[0].blocks[1].text, 'B');
  assert.equal(edited.steps[1], original.steps[1], 'untouched parts are shared, not copied');
  assert.ok(Array.isArray(edited.steps) && Array.isArray(edited.steps[0].blocks));
});

test('addLine appends an empty line of the chosen kind', () => {
  const edited = addLine(draft(), ['steps', 1, 'branches', 'com'], 'if');
  assert.deepEqual(edited.steps[1].branches.com, [{ type: 'if', label: 'Se ', text: '' }]);
  assert.deepEqual(addLine(draft(), LINES).steps[0].blocks.at(-1), { type: 'say', text: '' });
});

test('removeLine and moveLine reorder the lines without touching the original', () => {
  const original = draft();
  assert.deepEqual(removeLine(original, LINES, 1).steps[0].blocks.map((b) => b.text), ['A', 'C']);
  assert.deepEqual(moveLine(original, LINES, 2, -1).steps[0].blocks.map((b) => b.text), ['A', 'C', 'B']);
  assert.deepEqual(moveLine(original, LINES, 0, 1).steps[0].blocks.map((b) => b.text), ['B', 'A', 'C']);
  assert.equal(moveLine(original, LINES, 0, -1), original, 'moving the first line up does nothing');
  assert.deepEqual(original.steps[0].blocks.map((b) => b.text), ['A', 'B', 'C']);
});

test('itemsFromText keeps one question per line and drops blank lines', () => {
  assert.deepEqual(itemsFromText(' Primeira? \n\n Segunda? \n'), ['Primeira?', 'Segunda?']);
  assert.deepEqual(itemsFromText(undefined), []);
});

test('changeLineType keeps the text when switching between a sentence and a list', () => {
  const list = changeLineType({ type: 'say', text: 'Uma?\nDuas?', when: 'lembretes' }, 'list');
  assert.deepEqual(list, { type: 'list', when: 'lembretes', items: ['Uma?', 'Duas?'] });
  assert.deepEqual(changeLineType(list, 'say'), { type: 'say', when: 'lembretes', text: 'Uma? Duas?' });
  assert.deepEqual(changeLineType({ type: 'say', text: 'Ok.' }, 'if'), { type: 'if', label: 'Se ', text: 'Ok.' });
  assert.deepEqual(changeLineType({ type: 'if', label: 'Se confirmar', text: 'Ok.' }, 'note'), { type: 'note', text: 'Ok.' });
});

test('setWhen sets a condition and an empty value removes it', () => {
  assert.deepEqual(setWhen({ type: 'say', text: 'x' }, '!dominioIncluido'), { type: 'say', text: 'x', when: '!dominioIncluido' });
  assert.deepEqual(setWhen({ type: 'say', text: 'x', when: 'lembretes' }, ''), { type: 'say', text: 'x' });
});

test('insertToken puts the field at the cursor, replacing a selection', () => {
  assert.deepEqual(insertToken('Olá , tudo bem?', 4, 4, '[nome]'), { value: 'Olá [nome], tudo bem?', caret: 10 });
  assert.deepEqual(insertToken('Olá Rui', 4, 7, '[nome]'), { value: 'Olá [nome]', caret: 10 });
});

test('isDirty compares the content, not the object', () => {
  assert.equal(isDirty(draft(), draft()), false);
  assert.equal(isDirty(setIn(draft(), ['steps', 0, 'title'], 'Olá'), draft()), true);
});
