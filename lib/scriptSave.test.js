import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadScript, saveScript, saveSettings, loadSettings, parseSettings, validateScript, ScriptValidationError,
} from './scriptStore.js';

const original = await loadScript('v1');
const clone = () => structuredClone(original);
const NOW = new Date('2026-11-05T14:05:00.000Z');

async function tempScripts(withFile = true) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'scripts-'));
  if (withFile) await writeFile(path.join(dir, 'v1.json'), JSON.stringify(original));
  return dir;
}
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

/* Saving the script */

test('saveScript replaces the file and keeps a backup of the previous one', async () => {
  const dir = await tempScripts();
  const edited = clone();
  edited.steps[0].blocks[0].text = 'Boa tarde, é da [barbearia]?';

  await saveScript(edited, { version: 'v1', dir, now: NOW });

  assert.equal((await readJson(path.join(dir, 'v1.json'))).steps[0].blocks[0].text, 'Boa tarde, é da [barbearia]?');
  const backups = await readdir(path.join(dir, 'backups'));
  assert.deepEqual(backups, ['v1-2026-11-05T14-05-00-000Z.json']);
  assert.deepEqual(await readJson(path.join(dir, 'backups', backups[0])), original);
});

test('saveScript keeps only the known properties and trims the text', async () => {
  const dir = await tempScripts();
  const edited = clone();
  edited.steps[0].blocks[0] = { type: 'say', text: '  Olá [nome]  ', extra: 'x' };
  edited.steps[0].hacked = true;
  edited.steps[0].blocks[1].when = '';

  const saved = await saveScript(edited, { version: 'v1', dir, now: NOW });

  assert.deepEqual(saved.steps[0].blocks[0], { type: 'say', text: 'Olá [nome]' });
  assert.ok(!('hacked' in saved.steps[0]));
  assert.ok(!('when' in saved.steps[0].blocks[1]), 'an empty condition means "always"');
  assert.deepEqual(validateScript(saved), []);
});

test('saveScript writes nothing when the script has errors', async () => {
  const dir = await tempScripts();
  const broken = clone();
  broken.steps[1].blocks[0].text = 'Olá [nomee]';

  await assert.rejects(
    () => saveScript(broken, { version: 'v1', dir, now: NOW }),
    (error) => error instanceof ScriptValidationError && error.errors.some((e) => /\[nomee\]/.test(e)),
  );
  assert.deepEqual(await readJson(path.join(dir, 'v1.json')), original);
  await assert.rejects(() => readdir(path.join(dir, 'backups')), { code: 'ENOENT' });
});

test('saveScript refuses to change the version', async () => {
  const dir = await tempScripts();
  await assert.rejects(
    () => saveScript({ ...clone(), version: 'v2' }, { version: 'v1', dir, now: NOW }),
    (error) => error instanceof ScriptValidationError && /continuar a ser v1/.test(error.errors[0]),
  );
});

test('saveScript works when there is no previous file to back up', async () => {
  const dir = await tempScripts(false);
  await saveScript(clone(), { version: 'v1', dir, now: NOW });
  assert.deepEqual(await readdir(path.join(dir, 'backups')), []);
  assert.equal((await readJson(path.join(dir, 'v1.json'))).version, 'v1');
});

/* The structure stays fixed: only the text changes */

test('validateScript keeps the branches on steps 3 and 5 only', () => {
  const noBranches = clone();
  noBranches.steps[2] = { id: 'descobrir', title: 'Descobrir', blocks: [{ type: 'say', text: 'x' }] };
  assert.ok(validateScript(noBranches).some((e) => /faltam os ramos/.test(e)));

  const extraBranches = clone();
  extraBranches.steps[0].branches = { sem: [], com: [] };
  assert.ok(validateScript(extraBranches).some((e) => /este passo não tem ramos/.test(e)));
});

test('validateScript requires at least one line and limits the size', () => {
  const empty = clone();
  empty.steps[5].blocks = [];
  assert.ok(validateScript(empty).some((e) => /passo 6 \("pedido"\): faltam as linhas/.test(e)));

  const tooMany = clone();
  tooMany.steps[5].blocks = Array.from({ length: 21 }, () => ({ type: 'say', text: 'x' }));
  assert.ok(validateScript(tooMany).some((e) => /no máximo 20 linhas/.test(e)));

  const tooLong = clone();
  tooLong.steps[5].blocks[0].text = 'x'.repeat(601);
  tooLong.steps[5].title = 'x'.repeat(41);
  tooLong.objections[0].label = '';
  const errors = validateScript(tooLong);
  assert.ok(errors.some((e) => /texto demasiado longo/.test(e)));
  assert.ok(errors.some((e) => /o título demasiado longo/.test(e)));
  assert.ok(errors.some((e) => /falta o nome do botão/.test(e)));
});

/* Settings */

test('parseSettings needs both flags as true or false', () => {
  assert.deepEqual(parseSettings({ lembretes: true, dominioIncluido: false }), { ok: true, value: { lembretes: true, dominioIncluido: false } });
  assert.equal(parseSettings({ lembretes: 'sim', dominioIncluido: false }).ok, false);
  assert.equal(parseSettings({ lembretes: true }).ok, false);
  assert.equal(parseSettings(null).ok, false);
});

test('saveSettings writes the file that loadSettings reads', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'settings-'));
  const file = path.join(dir, 'config', 'settings.json');
  await saveSettings({ lembretes: true, dominioIncluido: false, extra: 1 }, file);
  assert.deepEqual((await loadSettings(file)).settings, { lembretes: true, dominioIncluido: false });
  assert.deepEqual(await readJson(file), { lembretes: true, dominioIncluido: false });
  await assert.rejects(() => saveSettings({ lembretes: 1, dominioIncluido: false }, file), ScriptValidationError);
});
