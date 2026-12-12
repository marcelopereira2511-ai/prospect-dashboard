// "Procurar clientes": search an area, choose the barbershops worth it, and create their sheets.
import { h, api } from './dom.js';
import { formatRating, plural } from './format.js';

const STORAGE_KEY = 'procurar:ultima';
const POLL_MS = 3000;
const MAX_BATCH = 20;
const TOP_PICK = 10;
const PRICE_PER_PLACE_USD = 0.004; // Google Maps search, per place found
const PRICE_PER_SHEET_USD = 0.08; // full research of one sheet
const JOB_LABELS = { queued: 'Em fila', running: 'A pesquisar…', done: 'Pronta', failed: 'Falhou' };
const JOB_TONES = { queued: 'info', running: 'info', done: 'good', failed: 'weak' };
const WEBSITE_LABELS = { none: 'Sem website', social: 'Só página social', own: 'Com website' };

const $ = (id) => document.getElementById(id);
const els = {
  form: $('discover-form'),
  button: $('discover-button'),
  cost: $('search-cost'),
  status: $('discover-status'),
  banners: $('banners'),
  toolbar: $('results-toolbar'),
  summary: $('results-summary'),
  selectTop: $('select-top'),
  clear: $('clear-selection'),
  create: $('create-sheets'),
  createCost: $('create-cost'),
  results: $('results'),
  demoBadge: $('demo-badge'),
};

let current = null; // { discoveryId, city, term, results, jobs }
let expired = false;
let pollTimer = null;
const selected = new Set();

const usd = (value) => `${value.toFixed(2).replace('.', ',')} US$`;
const isPending = (job) => job && (job.status === 'queued' || job.status === 'running');
const canPick = (result) => !result.closed && !result.existingBusinessId && !current.jobs[result.placeId] && !expired;

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle('error', isError);
}

function remember() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Without storage the results are simply not kept when leaving the page.
  }
}

function showSearchCost() {
  const limit = Number(new FormData(els.form).get('limit'));
  els.cost.textContent = `Esta pesquisa custa cerca de ${usd(limit * PRICE_PER_PLACE_USD)} em créditos do Apify. Cada ficha criada depois custa cerca de ${usd(PRICE_PER_SHEET_USD)}.`;
}

function stateCell(result) {
  const job = current.jobs[result.placeId];
  const businessId = job?.businessId ?? result.existingBusinessId;
  const link = businessId ? h('a', { href: `/ficha.html?id=${encodeURIComponent(businessId)}` }, 'Abrir ficha') : null;
  if (job) {
    return h('div', { className: 'discover-state' }, h('span', { className: `chip ${JOB_TONES[job.status]}` }, JOB_LABELS[job.status]), link, job.error ? h('small', { className: 'error-text' }, job.error) : null);
  }
  if (result.existingBusinessId) return h('div', { className: 'discover-state' }, h('span', { className: 'chip info' }, 'Já tens ficha'), link);
  return h('div', { className: 'discover-state' });
}

function resultItem(result) {
  const checkbox = h('input', {
    type: 'checkbox',
    checked: selected.has(result.placeId),
    disabled: !canPick(result),
    'data-place': result.placeId,
    'aria-label': `Escolher ${result.title}`,
  });
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) selected.add(result.placeId);
    else selected.delete(result.placeId);
    updateSelection();
  });
  const facts = [result.rating === null ? 'sem nota' : `★ ${formatRating(result.rating)}`, plural(result.reviewsCount, 'review'), WEBSITE_LABELS[result.websiteKind]];
  return h(
    'li',
    { className: `discover-item${result.closed ? ' closed' : ''}` },
    h(
      'label',
      { className: 'discover-pick' },
      checkbox,
      h('span', { className: `score${result.score ? '' : ' zero'}`, title: 'Pontuação prévia' }, result.score ?? '—'),
      h(
        'span',
        { className: 'discover-main' },
        h('strong', {}, result.title),
        h('small', {}, result.address),
        h('small', {}, facts.join(' · ')),
        result.reasons.length ? h('span', { className: 'chips' }, ...result.reasons.map((reason) => h('span', { className: `chip ${reason.tone}` }, reason.label))) : null,
      ),
    ),
    stateCell(result),
  );
}

function updateSelection() {
  const count = selected.size;
  els.create.disabled = count === 0 || count > MAX_BATCH || expired;
  els.create.textContent = count ? `Criar ${plural(count, 'ficha')}` : 'Criar fichas';
  if (count > MAX_BATCH) els.createCost.textContent = `No máximo ${MAX_BATCH} de cada vez.`;
  else els.createCost.textContent = count ? `Cerca de ${usd(count * PRICE_PER_SHEET_USD)} em créditos do Apify.` : 'Escolhe as que te interessam.';
}

/** Re-renders the list and keeps the keyboard focus on the same checkbox. */
function renderResults() {
  if (!current) return;
  const focused = document.activeElement?.getAttribute?.('data-place');
  els.toolbar.hidden = false;
  els.summary.textContent = `${plural(current.results.length, 'resultado')} em ${current.city}, ordenados pela pontuação prévia.`;
  els.results.replaceChildren(...current.results.map(resultItem));
  if (focused) els.results.querySelector(`[data-place="${focused}"]`)?.focus();
  updateSelection();
}

function markExpired() {
  expired = true;
  selected.clear();
  renderResults();
  setStatus('Esta pesquisa expirou (ou o servidor foi reiniciado). Faz uma nova para criar mais fichas.', true);
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (Object.values(current?.jobs ?? {}).some(isPending)) pollTimer = setTimeout(refreshJobs, POLL_MS);
}

async function refreshJobs() {
  try {
    const view = await api('GET', `/api/discover/${current.discoveryId}`);
    current = { ...current, jobs: view.jobs };
    remember();
    renderResults();
    schedulePoll();
  } catch (error) {
    if (error.status === 404) markExpired();
    else setStatus(error.message, true);
  }
}

async function onSearch(event) {
  event.preventDefault();
  const data = new FormData(els.form);
  els.button.disabled = true;
  setStatus('A procurar no Google Maps… pode demorar até 2 minutos.');
  try {
    current = await api('POST', '/api/discover', { city: data.get('city'), limit: Number(data.get('limit')), term: data.get('term') });
    expired = false;
    selected.clear();
    remember();
    renderResults();
    setStatus(current.results.length ? 'Escolhe as que te interessam e carrega em Criar fichas.' : 'Não encontrei nada nesta zona. Experimenta outra zona ou outro termo.');
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    els.button.disabled = false;
  }
}

async function onCreate() {
  const placeIds = [...selected];
  els.create.disabled = true;
  setStatus('A pedir as fichas…');
  try {
    const view = await api('POST', `/api/discover/${current.discoveryId}/create`, { placeIds });
    current = { ...current, jobs: view.jobs };
    selected.clear();
    remember();
    renderResults();
    setStatus(`${plural(placeIds.length, 'ficha')} em preparação, duas de cada vez. Podes abrir as que ficarem prontas.`);
    schedulePoll();
  } catch (error) {
    if (error.status === 404) markExpired();
    else {
      setStatus(error.message, true);
      updateSelection();
    }
  }
}

function selectTop() {
  current.results.filter((r) => canPick(r) && r.score > 0).slice(0, TOP_PICK).forEach((r) => selected.add(r.placeId));
  renderResults();
}

async function showBanners() {
  try {
    const config = await api('GET', '/api/config');
    els.demoBadge.hidden = !config.demo;
    const notes = [];
    if (config.demo) notes.push('Modo demonstração: os resultados são fictícios e não gastam créditos.');
    if (!config.supabase) notes.push('Supabase não configurado: sem ele não há fichas.');
    if (!config.apify) notes.push('Falta APIFY_TOKEN no .env: sem ele não consigo procurar no Google Maps.');
    els.banners.replaceChildren(...notes.map((text) => h('p', { className: 'banner' }, text)));
  } catch {
    els.banners.replaceChildren(h('p', { className: 'banner error' }, 'Não consegui contactar o servidor local.'));
  }
}

function restore() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!saved?.discoveryId) return;
    current = saved;
    renderResults();
    refreshJobs();
  } catch {
    // A damaged saved search is ignored.
  }
}

els.form.addEventListener('submit', onSearch);
els.form.elements.limit.addEventListener('change', showSearchCost);
els.create.addEventListener('click', onCreate);
els.selectTop.addEventListener('click', selectTop);
els.clear.addEventListener('click', () => {
  selected.clear();
  renderResults();
});
showSearchCost();
showBanners();
restore();
