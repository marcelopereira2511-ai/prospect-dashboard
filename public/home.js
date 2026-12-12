// The start page: search for a barbershop and list the sheets already made.
import { h, api, downloadFile } from './dom.js';
import { formatRating, formatCount, plural, OUTCOME_LABELS } from './format.js';

const REFRESH_WHILE_RUNNING_MS = 3000;

const $ = (id) => document.getElementById(id);
const els = {
  form: $('search'),
  button: $('search-button'),
  status: $('search-status'),
  banners: $('banners'),
  leads: $('leads'),
};
let refreshTimer = null;

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle('error', isError);
}

async function showBanners() {
  try {
    const config = await api('GET', '/api/config');
    const notes = [];
    if (config.demo) notes.push('Modo demonstração: os dados das pesquisas são fictícios e não gastam créditos.');
    if (!config.supabase) notes.push('Supabase não configurado (SUPABASE_URL e SUPABASE_SERVICE_KEY no .env). Sem ele não há fichas.');
    if (!config.apify) notes.push('Falta APIFY_TOKEN no .env. Sem ele não consigo pesquisar no Google Maps nem no Instagram.');
    if (!config.firecrawl) notes.push('Falta FIRECRAWL_API_KEY no .env. Sem ela não leio o website da barbearia.');
    els.banners.replaceChildren(...notes.map((text) => h('p', { className: 'banner' }, text)));
  } catch {
    els.banners.replaceChildren(h('p', { className: 'banner error' }, 'Não consegui contactar o servidor local.'));
  }
}

function statusChip(business) {
  if (business.status === 'running') return h('span', { className: 'chip info' }, 'A pesquisar…');
  if (business.status === 'failed') return h('span', { className: 'chip weak' }, 'Falhou');
  return null;
}

function leadItem(business) {
  const maps = business.maps;
  const opportunities = business.diagnosis?.tags?.filter((t) => t.tone === 'weak').length ?? 0;
  const facts = maps
    ? `${business.city} · ★ ${formatRating(maps.rating)} · ${plural(maps.reviewsCount, 'review')}`
    : business.city;
  return h(
    'li',
    {},
    h(
      'a',
      { className: 'lead', href: `/ficha.html?id=${encodeURIComponent(business.id)}` },
      h('span', { className: 'lead-main' }, h('strong', {}, maps?.title ?? business.name), h('small', {}, facts)),
      h(
        'span',
        { className: 'lead-chips' },
        statusChip(business),
        business.status === 'done' && opportunities > 0 ? h('span', { className: 'chip weak' }, plural(opportunities, 'oportunidade')) : null,
        business.outcome ? h('span', { className: 'chip good' }, OUTCOME_LABELS[business.outcome]) : null,
      ),
    ),
  );
}

async function loadLeads() {
  clearTimeout(refreshTimer);
  try {
    const { businesses } = await api('GET', '/api/businesses');
    els.leads.replaceChildren(
      ...(businesses.length === 0 ? [h('li', { className: 'empty' }, 'Ainda não pesquisaste nenhuma barbearia.')] : businesses.map(leadItem)),
    );
    if (businesses.some((b) => b.status === 'running')) refreshTimer = setTimeout(loadLeads, REFRESH_WHILE_RUNNING_MS);
  } catch (error) {
    els.leads.replaceChildren(h('li', { className: 'empty' }, error.message));
  }
}

async function onSubmit(event) {
  event.preventDefault();
  const data = new FormData(els.form);
  els.button.disabled = true;
  setStatus('A criar a pesquisa…');
  try {
    const { id } = await api('POST', '/api/businesses', {
      name: data.get('name'),
      city: data.get('city'),
      instagram: data.get('instagram'),
    });
    location.href = `/ficha.html?id=${encodeURIComponent(id)}`;
  } catch (error) {
    setStatus(error.message, true);
    els.button.disabled = false;
  }
}

async function exportAll() {
  const button = $('export-all');
  const status = $('export-status');
  button.disabled = true;
  status.classList.remove('error');
  status.textContent = 'A preparar o ficheiro…';
  try {
    status.textContent = `Descarregado: ${await downloadFile('/api/export/fichas.csv')}`;
  } catch (error) {
    status.textContent = `Não consegui exportar: ${error.message}`;
    status.classList.add('error');
  } finally {
    button.disabled = false;
  }
}

$('export-all').addEventListener('click', exportAll);
els.form.addEventListener('submit', onSubmit);
showBanners();
loadLeads();
