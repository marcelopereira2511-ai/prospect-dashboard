// The global call script (scripts/<version>.json) and the settings (config/settings.json).
// Both are read on every request, so a change applies without restarting the server.
import { readFile, writeFile, rename, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SETTING_FLAGS } from '../public/call-script.js';
import { validateScript, normalizeScript } from '../public/script-validate.js';

export { validateScript };

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCRIPTS_DIR = path.join(ROOT, 'scripts');
export const SETTINGS_FILE = path.join(ROOT, 'config', 'settings.json');
// SCRIPT_VERSION in the .env picks scripts/<version>.json (v1 by default).
export const CURRENT_SCRIPT = process.env.SCRIPT_VERSION?.trim() || 'v1';

const VERSION = /^v\d{1,3}$/;

/** A script or settings change that was refused, with the list of problems for the page. */
export class ScriptValidationError extends Error {
  constructor(errors) {
    super(`O script tem erros: ${errors.join('; ')}`);
    this.errors = errors;
  }
}

/** Only an explicit `true` switches a setting on: the script never promises what is not confirmed. */
export function normalizeSettings(raw) {
  return Object.fromEntries(SETTING_FLAGS.map((flag) => [flag, raw?.[flag] === true]));
}

/** Settings sent by the editor: every flag must be present and be true or false. */
export function parseSettings(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Definições inválidas.' };
  const invalid = SETTING_FLAGS.find((flag) => typeof raw[flag] !== 'boolean');
  return invalid ? { ok: false, error: `A definição "${invalid}" tem de ser sim ou não.` } : { ok: true, value: normalizeSettings(raw) };
}

async function writeAtomically(file, content) {
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, content, 'utf8');
  await rename(temporary, file);
}

const fileStamp = (date) => date.toISOString().replace(/[:.]/g, '-');

/**
 * @param {string} [version]
 * @param {string} [dir]
 * @returns {Promise<object>} the validated script
 */
export async function loadScript(version = CURRENT_SCRIPT, dir = SCRIPTS_DIR) {
  if (!VERSION.test(version)) throw new Error(`Versão de script inválida: ${version}`);
  let script;
  try {
    script = JSON.parse(await readFile(path.join(dir, `${version}.json`), 'utf8'));
  } catch (error) {
    throw new Error(`Não consegui ler scripts/${version}.json: ${error.message}`);
  }
  const errors = validateScript(script);
  if (errors.length > 0) throw new Error(`O script ${version} tem erros: ${errors.join('; ')}`);
  return script;
}

/**
 * Replaces the current script file. The previous file is first copied to scripts/backups/,
 * and nothing is written when the script has errors.
 * @returns {Promise<object>} the clean script that was saved
 */
export async function saveScript(script, { version = CURRENT_SCRIPT, dir = SCRIPTS_DIR, now = new Date() } = {}) {
  if (!VERSION.test(version)) throw new Error(`Versão de script inválida: ${version}`);
  if (script?.version !== version) throw new ScriptValidationError([`a versão tem de continuar a ser ${version}`]);
  const errors = validateScript(script);
  if (errors.length > 0) throw new ScriptValidationError(errors);

  const clean = normalizeScript(script);
  const file = path.join(dir, `${version}.json`);
  const backups = path.join(dir, 'backups');
  await mkdir(backups, { recursive: true });
  try {
    await copyFile(file, path.join(backups, `${version}-${fileStamp(now)}.json`));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeAtomically(file, `${JSON.stringify(clean, null, 2)}\n`);
  return clean;
}

/**
 * Missing or broken settings fall back to everything off, with a warning.
 * @returns {Promise<{settings: object, warning: string | null}>}
 */
export async function loadSettings(file = SETTINGS_FILE) {
  try {
    return { settings: normalizeSettings(JSON.parse(await readFile(file, 'utf8'))), warning: null };
  } catch (error) {
    return { settings: normalizeSettings({}), warning: `config/settings.json ilegível (${error.message}); tudo desligado.` };
  }
}

/** @returns {Promise<object>} the settings that were saved */
export async function saveSettings(raw, file = SETTINGS_FILE) {
  const parsed = parseSettings(raw);
  if (!parsed.ok) throw new ScriptValidationError([parsed.error]);
  await mkdir(path.dirname(file), { recursive: true });
  await writeAtomically(file, `${JSON.stringify(parsed.value, null, 2)}\n`);
  return parsed.value;
}
