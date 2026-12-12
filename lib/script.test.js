import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validateScript, normalizeSettings, loadScript, loadSettings } from './scriptStore.js';
import { SCRIPT_STEP_IDS, OBJECTION_IDS, stepBlocks, objectionBlocks, scriptFlags } from '../public/call-script.js';

const script = await loadScript('v1');
const step = (id) => script.steps.find((s) => s.id === id);
const objection = (id) => script.objections.find((o) => o.id === id);
const textOf = (blocks) => blocks.map((b) => b.text ?? (b.items ?? []).join(' ')).join(' ');

const CLOSING = {
  two: { duasHoras: true, umaHora: false, semIntervalo: false },
  one: { duasHoras: false, umaHora: true, semIntervalo: false },
  none: { duasHoras: false, umaHora: false, semIntervalo: true },
};
const flags = (settings, closing = CLOSING.two) => scriptFlags(settings, { flags: closing });
const ALL_SETTINGS = [
  { lembretes: false, dominioIncluido: false },
  { lembretes: true, dominioIncluido: false },
  { lembretes: false, dominioIncluido: true },
  { lembretes: true, dominioIncluido: true },
];

/* The real script */

test('scripts/v1.json is valid, with the 7 steps and 6 objections in order', () => {
  assert.deepEqual(validateScript(script), []);
  assert.equal(script.version, 'v1');
  assert.deepEqual(script.steps.map((s) => s.id), [...SCRIPT_STEP_IDS]);
  assert.deepEqual(script.objections.map((o) => o.id), [...OBJECTION_IDS]);
  assert.match(script.objectionRule, /Uma tentativa por objeção/);
});

test('the reminder line only shows when the template does reminders', () => {
  for (const settings of ALL_SETTINGS) {
    const text = textOf(stepBlocks(step('valor'), { branch: 'sem', flags: flags(settings) }));
    assert.equal(/lembrete/.test(text), settings.lembretes, JSON.stringify(settings));
  }
});

test('the price answer only says "valor único" when the domain is included', () => {
  for (const settings of ALL_SETTINGS) {
    const lines = objectionBlocks(objection('preco'), flags(settings));
    assert.equal(lines.length, 1, 'exactly one price answer');
    assert.equal(/valor único/.test(lines[0].text), settings.dominioIncluido);
    assert.equal(/mais o domínio por ano/.test(lines[0].text), !settings.dominioIncluido);
  }
});

test('with the default settings no line promises reminders or an included domain', () => {
  const off = flags(normalizeSettings({}));
  const everything = [
    ...script.steps.flatMap((s) => ['sem', 'com'].flatMap((branch) => stepBlocks(s, { branch, flags: off }))),
    ...script.objections.flatMap((o) => objectionBlocks(o, off)),
  ];
  const text = textOf(everything);
  assert.doesNotMatch(text, /lembrete/);
  assert.doesNotMatch(text, /valor único/);
});

test('the closing step adapts to two hours, one hour or no pause', () => {
  const fecho = (closing) => textOf(stepBlocks(step('fecho'), { branch: 'sem', flags: flags({}, closing) }));
  assert.match(fecho(CLOSING.two), /\[hora A\] ou às \[hora B\]/);
  assert.match(fecho(CLOSING.one), /Pode ser \[dia\] às \[hora A\]\?/);
  assert.doesNotMatch(fecho(CLOSING.one), /hora B/);
  assert.match(fecho(CLOSING.none), /Pergunta-lhe a hora da pausa/);
  assert.doesNotMatch(fecho(CLOSING.none), /hora A/);
});

test('steps 3 and 5 have both branches; the platform appears only in "com"', () => {
  for (const id of ['descobrir', 'valor']) {
    assert.match(textOf(stepBlocks(step(id), { branch: 'com', flags: flags({}) })), /\[plataforma\]/);
    assert.doesNotMatch(textOf(stepBlocks(step(id), { branch: 'sem', flags: flags({}) })), /\[plataforma\]/);
  }
});

/* Validation */

const clone = () => structuredClone(script);

test('validateScript rejects steps out of order and missing objections', () => {
  const swapped = clone();
  [swapped.steps[0], swapped.steps[1]] = [swapped.steps[1], swapped.steps[0]];
  assert.ok(validateScript(swapped).some((e) => /devia ser "abertura"/.test(e)));

  const fewer = clone();
  fewer.objections.pop();
  assert.ok(validateScript(fewer).some((e) => /6 objeções/.test(e)));
});

test('validateScript rejects unknown fields, unknown conditions and empty lines', () => {
  const broken = clone();
  broken.steps[0].blocks[0].text = 'Olá [nomee]';
  broken.steps[1].blocks[0].when = 'talvez';
  broken.steps[3].blocks[0].text = ' ';
  const errors = validateScript(broken);
  assert.ok(errors.some((e) => /campo desconhecido \[nomee\]/.test(e)));
  assert.ok(errors.some((e) => /condição desconhecida "talvez"/.test(e)));
  assert.ok(errors.some((e) => /falta o texto/.test(e)));
});

test('validateScript rejects a step without one of its branches and a bad block type', () => {
  const broken = clone();
  delete broken.steps[2].branches.com;
  broken.steps[5].blocks[0].type = 'shout';
  const errors = validateScript(broken);
  assert.ok(errors.some((e) => /ramo "com": faltam as linhas/.test(e)));
  assert.ok(errors.some((e) => /tipo de linha desconhecido/.test(e)));
  assert.deepEqual(validateScript(null), ['o ficheiro não é um objeto JSON']);
});

/* Loading */

test('loadScript refuses version names that could escape the scripts folder', async () => {
  await assert.rejects(() => loadScript('../config/settings'), /Versão de script inválida/);
  await assert.rejects(() => loadScript('v999'), /Não consegui ler scripts\/v999\.json/);
});

test('loadScript reports the errors of a broken script file', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'script-'));
  await writeFile(path.join(dir, 'v2.json'), JSON.stringify({ ...clone(), version: 'v2', steps: [] }));
  await assert.rejects(() => loadScript('v2', dir), /O script v2 tem erros: .*7 passos/);
});

test('normalizeSettings only accepts an explicit true', () => {
  assert.deepEqual(normalizeSettings({ lembretes: true, dominioIncluido: 'sim' }), { lembretes: true, dominioIncluido: false });
  assert.deepEqual(normalizeSettings(undefined), { lembretes: false, dominioIncluido: false });
});

test('the shipped settings are both off, and a broken file turns everything off', async () => {
  assert.deepEqual((await loadSettings()).settings, { lembretes: false, dominioIncluido: false });

  const dir = await mkdtemp(path.join(os.tmpdir(), 'settings-'));
  const file = path.join(dir, 'settings.json');
  await writeFile(file, '{ "lembretes": true,');
  const broken = await loadSettings(file);
  assert.deepEqual(broken.settings, { lembretes: false, dominioIncluido: false });
  assert.match(broken.warning, /ilegível/);
});
