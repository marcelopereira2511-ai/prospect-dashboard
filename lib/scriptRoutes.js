// HTTP routes for the call script and its settings: read them, and save them from the editor.
import { HttpError, sendJson, readJson } from './http.js';
import { loadScript, loadSettings, saveScript, saveSettings, ScriptValidationError } from './scriptStore.js';

async function sendScript(res) {
  let script;
  try {
    script = await loadScript();
  } catch (error) {
    console.error(error.message);
    throw new HttpError(500, error.message);
  }
  const { settings, warning } = await loadSettings();
  if (warning) console.error(warning);
  sendJson(res, 200, { script, settings, warning });
}

/** Runs a save; refused content becomes a 400 with the list of problems. */
async function trySave(action, failure) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ScriptValidationError) throw new HttpError(400, 'Há erros por corrigir antes de gravar.', error.errors);
    console.error(error.message);
    throw new HttpError(500, failure);
  }
}

async function putScript(req, res) {
  const body = await readJson(req);
  const script = await trySave(() => saveScript(body?.script), 'Não consegui gravar o script.');
  sendJson(res, 200, { script });
}

async function putSettings(req, res) {
  const body = await readJson(req);
  const settings = await trySave(() => saveSettings(body?.settings), 'Não consegui gravar as definições.');
  sendJson(res, 200, { settings });
}

/** @returns {(req, res, url: URL) => Promise<boolean>} true when the request was handled here */
export function createScriptRoutes() {
  return async function handle(req, res, url) {
    if (url.pathname === '/api/script') {
      if (req.method === 'GET') await sendScript(res);
      else if (req.method === 'PUT') await putScript(req, res);
      else throw new HttpError(405, 'Método não permitido.');
      return true;
    }
    if (url.pathname === '/api/settings') {
      if (req.method === 'PUT') await putSettings(req, res);
      else throw new HttpError(405, 'Método não permitido.');
      return true;
    }
    return false;
  };
}
