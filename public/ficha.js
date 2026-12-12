// The call sheet page: two tabs (Ficha and Chamada) and a right-hand column shared by both.
// Switching tabs only hides and shows the left side, so a recording, its timer and the notes are never touched.
import { h, api, downloadFile } from './dom.js';
import { mountRecorderPanel } from './recorder-panel.js';
import { renderHeader, renderProgress, renderNumbers, renderTags, renderQuestions, renderSources, isWorking } from './ficha-view.js';
import { renderDetails } from './ficha-details.js';
import { OUTCOME_LABELS, plural } from './format.js';
import { TABS, tabFromHash } from './tabs.js';
import { STOP_STAGES } from './call-script.js';
import { createCallSession } from './call-session.js';
import { mountCallTab } from './call-tab.js';

const POLL_MS = 2000;
const SAVE_DELAY_MS = 800;
const DEFAULT_SCRIPT_VERSION = 'v1';
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const $ = (id) => document.getElementById(id);
const els = {
  tablist: document.querySelector('[role="tablist"]'),
  tabs: { ficha: $('tab-ficha'), chamada: $('tab-chamada') },
  panels: { ficha: $('panel-ficha'), chamada: $('panel-chamada') },
  sheet: $('sheet'),
  callTab: $('call-tab'),
  outcome: $('outcome'),
  stops: $('stopped-at'),
  callStatus: $('call-status'),
  newCall: $('new-call'),
  sideStatus: $('side-status'),
  pain: $('pain'),
  painStatus: $('pain-status'),
  notes: $('notes'),
  notesStatus: $('notes-status'),
  recorder: $('recorder'),
  demoBadge: $('demo-badge'),
  exportOne: $('export-one'),
};

const businessId = new URLSearchParams(location.search).get('id');
const businessUrl = `/api/businesses/${businessId}`;
const openSections = new Set();
let business = null;
let scriptData = null;
let callTab = null;
let pollTimer = null;
let textsLoaded = false;

const session = createCallSession({
  businessId,
  getScriptVersion: () => scriptData?.script?.version ?? DEFAULT_SCRIPT_VERSION,
  onChange: renderCallState,
});

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle('error', isError);
}

/* ---------- Tabs ---------- */

function showTab(name) {
  for (const tab of TABS) {
    const active = tab === name;
    els.tabs[tab].classList.toggle('active', active);
    els.tabs[tab].setAttribute('aria-selected', String(active));
    els.tabs[tab].tabIndex = active ? 0 : -1;
    els.panels[tab].hidden = !active;
  }
}

function onTabKeydown(event) {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  const current = TABS.indexOf(tabFromHash(location.hash));
  const next = TABS[(current + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
  event.preventDefault();
  location.hash = next;
  els.tabs[next].focus();
}

/* ---------- Ficha tab ---------- */

function renderSheet() {
  els.sheet.replaceChildren(
    ...[
      renderHeader(business),
      renderProgress(business),
      renderNumbers(business),
      renderTags(business),
      renderQuestions(business),
      ...renderDetails(business, { openKeys: openSections, onInstagram: saveInstagram }),
      renderSources(business),
    ].filter(Boolean),
  );
  document.title = `${business.maps?.title ?? business.name} · Ficha de chamada`;
}

function trackOpenSections(event) {
  const { key } = event.target.dataset ?? {};
  if (!key) return;
  if (event.target.open) openSections.add(key);
  else openSections.delete(key);
}

/* ---------- Right-hand column ---------- */

function renderOutcome() {
  els.outcome.replaceChildren(
    ...Object.entries(OUTCOME_LABELS).map(([value, label]) => {
      const pressed = business?.outcome === value;
      return h('button', { type: 'button', className: `outcome-btn${pressed ? ' active' : ''}`, 'aria-pressed': String(pressed), onclick: () => chooseOutcome(pressed ? null : value) }, label);
    }),
  );
}

function callStatusText(state) {
  if (state.error) return [`Não consegui registar a chamada: ${state.error}`, true];
  if (!state.id) return ['A chamada fica registada na primeira ação.', false];
  const time = new Date(state.createdAt).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  return [`Chamada das ${time} · ${plural(state.objections.length, 'objeção', 'objeções')}`, false];
}

function renderCallState(state) {
  els.stops.replaceChildren(
    ...Object.entries(STOP_STAGES).map(([value, label]) => {
      const pressed = state.stoppedAt === value;
      return h('button', { type: 'button', className: `stop-btn${pressed ? ' active' : ''}`, 'aria-pressed': String(pressed), onclick: () => session.setStoppedAt(pressed ? null : value) }, label);
    }),
  );
  setStatus(els.callStatus, ...callStatusText(state));
  callTab?.refresh();
}

async function chooseOutcome(outcome) {
  session.setResult(outcome);
  try {
    business = (await api('PATCH', businessUrl, { outcome })).business;
    renderOutcome();
    setStatus(els.sideStatus, '');
  } catch (error) {
    setStatus(els.sideStatus, `Não consegui guardar o resultado: ${error.message}`, true);
  }
}

/** Saves a text field of the business a moment after typing stops, and when leaving the field. */
function autosave(textarea, statusElement, field, savedMessage) {
  let timer = null;
  const save = async () => {
    clearTimeout(timer);
    timer = null;
    try {
      await api('PATCH', businessUrl, { [field]: textarea.value });
      setStatus(statusElement, savedMessage);
    } catch (error) {
      setStatus(statusElement, `Não consegui guardar: ${error.message}`, true);
    }
  };
  textarea.addEventListener('input', () => {
    setStatus(statusElement, 'A guardar…');
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY_MS);
  });
  textarea.addEventListener('blur', () => timer && save());
}

/* ---------- Data ---------- */

function mountCallTabWhenReady() {
  if (callTab || !business || !scriptData) return;
  callTab = mountCallTab(els.callTab, {
    getBusiness: () => business,
    script: scriptData.script,
    settings: scriptData.settings,
    warning: scriptData.warning,
    session,
    getPain: () => els.pain.value,
    onCardChange: async (callCard) => {
      business = (await api('PATCH', businessUrl, { callCard })).business;
      callTab.update();
    },
  });
}

function showBusiness(next) {
  business = next;
  renderSheet();
  renderOutcome();
  if (!textsLoaded) {
    els.notes.value = business.notes;
    els.pain.value = business.pain ?? '';
    textsLoaded = true;
  }
  mountCallTabWhenReady();
  callTab?.update();
  clearTimeout(pollTimer);
  if (isWorking(business)) pollTimer = setTimeout(refresh, POLL_MS);
}

async function refresh() {
  try {
    showBusiness((await api('GET', businessUrl)).business);
  } catch (error) {
    els.sheet.replaceChildren(h('div', { className: 'banner error', role: 'alert' }, error.message));
  }
}

async function loadScript() {
  try {
    scriptData = await api('GET', '/api/script');
    mountCallTabWhenReady();
  } catch (error) {
    els.callTab.replaceChildren(h('div', { className: 'banner error', role: 'alert' }, error.message));
  }
}

async function saveInstagram(handle) {
  showBusiness((await api('POST', `${businessUrl}/instagram`, { handle })).business);
}

async function exportThis() {
  els.exportOne.disabled = true;
  try {
    setStatus(els.sideStatus, `Descarregado: ${await downloadFile(`${businessUrl}/export.csv`)}`);
  } catch (error) {
    setStatus(els.sideStatus, `Não consegui exportar: ${error.message}`, true);
  } finally {
    els.exportOne.disabled = false;
  }
}

async function showDemoBadge() {
  try {
    els.demoBadge.hidden = !(await api('GET', '/api/config')).demo;
  } catch {
    // The badge is only a hint; the page works without it.
  }
}

function init() {
  if (!ID_PATTERN.test(businessId ?? '')) {
    els.sheet.replaceChildren(h('div', { className: 'banner error', role: 'alert' }, 'Ficha inválida. ', h('a', { href: '/' }, 'Voltar às fichas')));
    return;
  }
  showTab(tabFromHash(location.hash));
  window.addEventListener('hashchange', () => showTab(tabFromHash(location.hash)));
  els.tablist.addEventListener('keydown', onTabKeydown);
  els.sheet.addEventListener('toggle', trackOpenSections, true);
  autosave(els.notes, els.notesStatus, 'notes', 'Notas guardadas.');
  autosave(els.pain, els.painStatus, 'pain', 'Dor guardada.');
  els.pain.addEventListener('input', () => callTab?.setPain());
  els.exportOne.addEventListener('click', exportThis);
  els.newCall.addEventListener('click', () => {
    session.reset();
    callTab?.resetCall();
  });
  renderCallState(session.state);
  mountRecorderPanel(els.recorder, { businessId, getCallId: () => session.ensure() });
  showDemoBadge();
  refresh();
  loadScript();
}

init();
