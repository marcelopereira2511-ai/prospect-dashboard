// The call recorder and the list of calls of one business sheet.
import { startCapture, listMicrophones, CaptureError } from './recorder.js';
import { SILENCE_RMS, levelToPercent, peakToDb } from './meter.js';
import { h, api, confirmDialog } from './dom.js';
import { formatClock } from './format.js';

const SOURCE_LABELS = { system: 'Áudio do sistema', mic: 'Microfone', mix: 'Conversa' };
const MODE_LABELS = { whatsapp: 'WhatsApp', speaker: 'Altifalante' };
const MODES = [
  { value: 'whatsapp', title: 'WhatsApp Desktop', sub: 'áudio do sistema (cliente) + microfone (tu)' },
  { value: 'speaker', title: 'Altifalante', sub: 'só o microfone, numa pista' },
];
const MODE_HINTS = {
  whatsapp:
    'Ao gravar, o Chrome abre uma janela: escolhe "Ecrã inteiro" e ativa "Partilhar áudio do sistema". Usa o microfone do PC e não o dos fones Bluetooth, para não baixar a qualidade do som.',
  speaker: 'Põe a chamada em altifalante, perto do microfone do PC. Grava tudo numa só pista, sem separar quem fala.',
};
const TIMER_INTERVAL_MS = 500;

function describeCaptureError(error) {
  if (error instanceof CaptureError) return error.message;
  switch (error?.name) {
    case 'NotAllowedError':
      return 'A permissão foi recusada ou a janela de partilha foi cancelada.';
    case 'NotFoundError':
      return 'Não encontrei o microfone selecionado.';
    case 'NotReadableError':
      return 'O microfone está a ser usado por outra aplicação.';
    default:
      return `Não consegui iniciar a gravação: ${error?.message ?? 'erro desconhecido'}.`;
  }
}

function meter(label, bar) {
  return h('div', { className: 'meter' }, h('span', { className: 'meter-label' }, label), h('div', { className: 'bar' }, bar));
}

function buildUi() {
  const ui = {
    modeRadios: MODES.map((mode, index) =>
      h(
        'label',
        { className: 'choice' },
        h('input', { type: 'radio', name: 'mode', value: mode.value, checked: index === 0 }),
        h('span', {}, h('strong', {}, mode.title), h('small', {}, mode.sub)),
      ),
    ),
    mic: h('select', {}, h('option', { value: '' }, 'Predefinido do sistema')),
    hint: h('p', { className: 'hint' }),
    toggle: h('button', { type: 'button', textContent: 'Gravar' }),
    timer: h('span', { className: 'timer', textContent: '00:00' }),
    status: h('p', { className: 'status', role: 'status', 'aria-live': 'polite' }),
    bars: { system: h('i'), mic: h('i') },
    result: h('div', { className: 'call-result', hidden: true }),
    historyStatus: h('p', { className: 'status', role: 'status', 'aria-live': 'polite' }),
    history: h('ul', { className: 'history' }),
  };
  ui.meters = { system: meter('Áudio do sistema', ui.bars.system), mic: meter('Microfone', ui.bars.mic) };
  ui.root = h(
    'section',
    { className: 'card recorder' },
    h('h2', {}, 'Gravar chamada'),
    h('div', { className: 'modes' }, ...ui.modeRadios),
    h('details', { className: 'audio-options' }, h('summary', {}, 'Opções de áudio'), h('label', { className: 'field' }, h('span', {}, 'Microfone'), ui.mic)),
    ui.hint,
    h('div', { className: 'controls' }, ui.toggle, ui.timer),
    h('div', { className: 'meters' }, ui.meters.system, ui.meters.mic),
    ui.status,
    ui.result,
    h('h3', {}, 'Chamadas desta barbearia'),
    ui.historyStatus,
    ui.history,
  );
  return ui;
}

function trackChip(result, outcome) {
  const db = peakToDb(result.peak);
  const level = db === null ? 'sem sinal' : `pico ${db} dB`;
  const label = SOURCE_LABELS[result.source];
  if (outcome === 'silent') return h('li', { className: 'bad' }, `${label}: silêncio (${level}), não transcrito`);
  if (outcome === 'failed') return h('li', { className: 'bad' }, `${label}: transcrição falhou`);
  return h('li', { className: 'ok' }, `${label}: ${level}`);
}

function transcriptLines(lines) {
  if (lines.length === 0) return [h('li', { className: 'empty' }, 'Não foi ouvida nenhuma fala.')];
  return lines.map((line) =>
    h(
      'li',
      {},
      h('span', { className: 'time' }, formatClock(line.start)),
      h('span', { className: `who ${line.source}` }, line.speaker),
      h('span', {}, line.text),
    ),
  );
}

async function transcribeTrack(session, result) {
  const query = new URLSearchParams({ source: result.source, session, offset: String(result.offsetSec) });
  const response = await fetch(`/api/transcribe?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': result.blob.type || 'audio/webm' },
    body: result.blob,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `Erro ${response.status}`);
  return { source: result.source, segments: data.segments, storagePath: data.storagePath, storageError: data.storageError };
}

/**
 * Mounts the recorder in `root`. Every saved recording belongs to `businessId`, and to the
 * current call when `getCallId` gives one (it resolves with null when there is none).
 * @param {HTMLElement} root
 * @param {{businessId: string, getCallId?: () => Promise<string | null>}} options
 */
export function mountRecorderPanel(root, { businessId, getCallId = async () => null }) {
  const ui = buildUi();
  root.replaceChildren(ui.root);
  const safeCallId = () => Promise.resolve().then(getCallId).catch(() => null);

  let capture = null;
  let timerId = null;
  let startedAt = 0;

  const selectedMode = () => ui.modeRadios.find((label) => label.querySelector('input').checked).querySelector('input').value;
  const setControlsDisabled = (disabled) => {
    ui.modeRadios.forEach((label) => (label.querySelector('input').disabled = disabled));
    ui.mic.disabled = disabled;
  };
  const setStatus = (message, isError = false) => {
    ui.status.textContent = message;
    ui.status.classList.toggle('error', isError);
  };
  const setHistoryStatus = (message, isError = false) => {
    ui.historyStatus.textContent = message;
    ui.historyStatus.classList.toggle('error', isError);
  };
  const updateMeter = (key, rms) => {
    if (ui.bars[key]) ui.bars[key].style.width = `${levelToPercent(rms)}%`;
  };
  const resetMeters = () => Object.keys(ui.bars).forEach((key) => updateMeter(key, 0));

  function applyMode() {
    const mode = selectedMode();
    ui.hint.textContent = MODE_HINTS[mode];
    ui.meters.system.hidden = mode !== 'whatsapp';
  }

  async function refreshMicrophones() {
    try {
      const previous = ui.mic.value;
      const mics = await listMicrophones();
      ui.mic.replaceChildren(h('option', { value: '' }, 'Predefinido do sistema'), ...mics.map((m) => h('option', { value: m.id }, m.label)));
      if (mics.some((m) => m.id === previous)) ui.mic.value = previous;
    } catch {
      // The default option stays available if the device list cannot be read.
    }
  }

  function showResult(chips, lines) {
    ui.result.hidden = false;
    ui.result.replaceChildren(h('ul', { className: 'chips' }, ...chips), h('ol', { className: 'lines' }, ...transcriptLines(lines)));
  }

  async function processRecording(current, durationS) {
    const results = await current.stop();
    const audible = results.filter((r) => r.peak >= SILENCE_RMS);
    const chips = results.filter((r) => r.peak < SILENCE_RMS).map((r) => trackChip(r, 'silent'));

    setStatus('A transcrever…');
    const settled = await Promise.allSettled(audible.map((r) => transcribeTrack(current.session, r)));
    const tracks = [];
    const problems = [];
    settled.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') {
        tracks.push(outcome.value);
        chips.push(trackChip(audible[index], 'ok'));
        if (outcome.value.storageError) problems.push(outcome.value.storageError);
      } else {
        chips.push(trackChip(audible[index], 'failed'));
        problems.push(outcome.reason.message);
      }
    });

    if (tracks.length === 0) {
      showResult(chips, []);
      setStatus(problems[0] ?? 'Não foi detetado áudio. Confirma as fontes e tenta outra vez.', true);
      return;
    }

    setStatus('A guardar…');
    const callId = await safeCallId();
    const done = await api('POST', '/api/finish', { session: current.session, mode: selectedMode(), durationS, businessId, callId, tracks });
    chips.push(h('li', { className: done.saved ? 'ok' : 'bad' }, done.saved ? 'Guardado' : done.saveError));
    showResult(chips, done.lines);
    setStatus(problems[0] ?? (done.saved ? 'Concluído.' : 'Concluído, mas sem guardar.'), Boolean(problems[0]));
    await loadHistory();
  }

  async function stopRecording() {
    if (!capture) return;
    const current = capture;
    capture = null;
    clearInterval(timerId);
    const durationS = Math.round((performance.now() - startedAt) / 1000);
    ui.toggle.disabled = true;
    ui.toggle.classList.remove('recording');
    ui.toggle.textContent = 'A processar…';
    setStatus('A terminar a gravação…');
    try {
      await processRecording(current, durationS);
    } catch (error) {
      setStatus(`Algo correu mal: ${error.message}`, true);
    } finally {
      resetMeters();
      ui.toggle.disabled = false;
      ui.toggle.textContent = 'Gravar';
      setControlsDisabled(false);
    }
  }

  async function startRecording() {
    setStatus('A pedir permissões…');
    ui.toggle.disabled = true;
    try {
      capture = await startCapture({
        mode: selectedMode(),
        micDeviceId: ui.mic.value || undefined,
        onLevel: updateMeter,
        onSystemEnded: () => {
          setStatus('A partilha de ecrã terminou. A parar a gravação.');
          stopRecording();
        },
      });
    } catch (error) {
      setStatus(describeCaptureError(error), true);
      ui.toggle.disabled = false;
      return;
    }
    startedAt = performance.now();
    ui.result.hidden = true;
    ui.timer.textContent = '00:00';
    timerId = setInterval(() => {
      ui.timer.textContent = formatClock((performance.now() - startedAt) / 1000);
    }, TIMER_INTERVAL_MS);
    setControlsDisabled(true);
    ui.toggle.classList.add('recording');
    ui.toggle.textContent = 'Parar';
    ui.toggle.disabled = false;
    setStatus('A gravar…');
    safeCallId(); // starting to record is the first action of a call
    refreshMicrophones();
  }

  async function deleteCall(rec, summary, button) {
    const confirmed = await confirmDialog({
      title: 'Apagar esta gravação?',
      message: `Vais apagar o áudio e a transcrição de ${summary}. Isto não se pode desfazer.`,
      confirmLabel: 'Sim, apagar',
    });
    if (!confirmed) return;
    button.disabled = true;
    setHistoryStatus('A apagar…');
    try {
      await api('DELETE', `/api/recordings/${encodeURIComponent(rec.id)}`);
      setHistoryStatus('Gravação apagada.');
      await loadHistory();
    } catch (error) {
      if (error.status === 404) {
        setHistoryStatus(error.message);
        await loadHistory();
        return;
      }
      button.disabled = false;
      setHistoryStatus(`Não consegui apagar: ${error.message}`, true);
    }
  }

  function historyItem(rec) {
    const when = new Date(rec.created_at).toLocaleString('pt-PT');
    const summary = `${when} · ${MODE_LABELS[rec.mode] ?? rec.mode} · ${formatClock(rec.duration_s)}`;
    const button = h('button', { type: 'button', className: 'danger-outline', textContent: 'Apagar' });
    button.setAttribute('aria-label', `Apagar a gravação de ${summary}`);
    button.addEventListener('click', () => deleteCall(rec, summary, button));
    return h(
      'li',
      { className: 'history-item' },
      h('details', {}, h('summary', {}, summary), h('pre', {}, rec.text || '(sem texto)')),
      button,
    );
  }

  async function loadHistory() {
    try {
      const data = await api('GET', `/api/recordings?business=${encodeURIComponent(businessId)}`);
      ui.history.replaceChildren(
        ...(data.recordings.length === 0
          ? [h('li', { className: 'empty' }, 'Ainda não há gravações desta barbearia.')]
          : data.recordings.map(historyItem)),
      );
    } catch (error) {
      ui.history.replaceChildren(h('li', { className: 'empty' }, error.message || 'Não consegui carregar as gravações.'));
    }
  }

  ui.toggle.addEventListener('click', () => (capture ? stopRecording() : startRecording()));
  ui.modeRadios.forEach((label) => label.querySelector('input').addEventListener('change', applyMode));

  applyMode();
  if (navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder) {
    refreshMicrophones();
  } else {
    ui.toggle.disabled = true;
    setStatus('Este browser não suporta a gravação. Usa o Chrome ou o Edge no computador.', true);
  }
  loadHistory();
}
