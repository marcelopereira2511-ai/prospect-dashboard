// The "details" part of the call sheet: Google, website, Instagram and the neighbourhood competitors.
import { h, externalLink } from './dom.js';
import { formatRating, formatCount, formatPercent, relativeDays } from './format.js';

const WEBSITE_KINDS = { own: 'Website próprio', social: 'Só página social', none: 'Sem website' };
const INSTAGRAM_URL = 'https://www.instagram.com/';

function section(key, title, openKeys, ...content) {
  const node = h('details', { className: 'detail', open: openKeys.has(key) }, h('summary', {}, title), h('div', { className: 'detail-body' }, ...content));
  node.dataset.key = key;
  return node;
}

/** Definition list. Pairs with a null value are left out. */
function facts(pairs) {
  return h('dl', { className: 'facts' }, ...pairs.filter(([, value]) => value !== null && value !== undefined && value !== '').flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)]));
}

const yesNo = (value) => (value ? 'Sim' : 'Não');

function distribution(counts) {
  if (!counts) return null;
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0) || 1;
  return h(
    'div',
    { className: 'dist', role: 'group', 'aria-label': 'Distribuição das estrelas' },
    ...[5, 4, 3, 2, 1].map((stars) => {
      const bar = h('i');
      bar.style.width = `${Math.round((counts[stars] / total) * 100)}%`;
      return h('div', { className: 'dist-row' }, h('span', {}, `${stars}★`), h('div', { className: 'bar' }, bar), h('span', { className: 'dist-count' }, formatCount(counts[stars])));
    }),
  );
}

function openingHours(hours) {
  if (!hours?.length) return null;
  return h('table', { className: 'plain' }, h('tbody', {}, ...hours.map((d) => h('tr', {}, h('th', { scope: 'row' }, d.day), h('td', {}, d.hours)))));
}

function googleSection(business, openKeys) {
  const { maps, reviews } = business;
  return section(
    'google',
    'Google',
    openKeys,
    facts([
      ['Nota', `${formatRating(maps.rating)} (${formatCount(maps.reviewsCount)} reviews)`],
      ['Fotos', maps.imagesCount === null ? null : formatCount(maps.imagesCount)],
      ['Preço', maps.priceLevel],
      ['Perfil reclamado pelo dono', maps.unclaimed ? 'Não' : 'Sim'],
      ['Reviews com resposta do dono', reviews ? `${formatPercent(reviews.ownerReplyRate)} (últimas ${reviews.fetched})` : null],
    ]),
    distribution(maps.distribution),
    openingHours(maps.openingHours),
  );
}

function websiteSection(website, openKeys) {
  if (!website) return null;
  const content = [facts([['Estado', WEBSITE_KINDS[website.kind]], ['Endereço', website.url ? externalLink(website.url) : null]])];
  if (website.statusCode !== null) {
    content.push(
      facts([
        ['Abre', yesNo(website.reachable)],
        ['HTTPS', yesNo(website.https)],
        ['Marcação online', website.bookingProvider ? `Sim (${website.bookingProvider})` : yesNo(website.hasBooking)],
        ['Preços visíveis', yesNo(website.hasPrices)],
        ['WhatsApp', yesNo(website.hasWhatsapp)],
      ]),
    );
  } else if (website.kind === 'own') {
    content.push(h('p', { className: 'hint' }, 'A página não foi lida, por isso não sei se tem marcação ou preços.'));
  }
  return section('website', 'Website', openKeys, ...content);
}

function instagramForm(business, onSubmit) {
  const input = h('input', { type: 'text', name: 'handle', placeholder: '@nome ou endereço do perfil', autocomplete: 'off' });
  input.setAttribute('aria-label', 'Instagram da barbearia');
  const button = h('button', { type: 'submit', className: 'secondary' }, business.instagram ? 'Trocar' : 'Procurar');
  const status = h('p', { className: 'status', role: 'status', 'aria-live': 'polite' });
  const form = h('form', { className: 'inline-form' }, input, button);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    input.disabled = true;
    button.disabled = true;
    status.classList.remove('error');
    status.textContent = 'A procurar… (pode demorar até 1 minuto)';
    try {
      await onSubmit(value);
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('error');
      input.disabled = false;
      button.disabled = false;
    }
  });
  const hint = business.instagram ? 'Não é este perfil? Escreve o certo.' : 'Se souberes qual é o Instagram, escreve-o aqui.';
  return h('div', { className: 'instagram-form' }, h('p', { className: 'hint' }, hint), form, status);
}

function instagramSection(business, openKeys, onInstagram) {
  const { instagram } = business;
  const profile = instagram
    ? facts([
        ['Perfil', externalLink(`${INSTAGRAM_URL}${instagram.handle}/`, `@${instagram.handle}`)],
        ['Seguidores', formatCount(instagram.followers)],
        ['A seguir', formatCount(instagram.following)],
        ['Publicações', formatCount(instagram.postsCount)],
        ['Média de gostos', instagram.avgLikes === null ? null : formatCount(instagram.avgLikes)],
        ['Último post', instagram.lastPostAt ? relativeDays(instagram.lastPostAt) : null],
        ['Link na bio', instagram.externalUrl ? externalLink(instagram.externalUrl) : 'Nenhum'],
        ['Bio', instagram.bio || null],
      ])
    : h('p', { className: 'hint' }, business.steps?.instagram?.error ?? 'Sem dados de Instagram.');
  return section('instagram', 'Instagram', openKeys, profile, instagramForm(business, onInstagram));
}

function competitorsSection(business, openKeys) {
  const { competitors = [], diagnosis } = business;
  if (competitors.length === 0) return null;
  const summary = diagnosis?.competitors;
  return section(
    'competitors',
    'Barbearias da zona',
    openKeys,
    summary ? h('p', { className: 'hint' }, `Mediana de reviews: ${formatCount(summary.medianReviews)} · nota média: ${formatRating(summary.avgRating)}`) : null,
    h(
      'table',
      { className: 'plain' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Barbearia'), h('th', { scope: 'col' }, 'Nota'), h('th', { scope: 'col' }, 'Reviews'))),
      h('tbody', {}, ...competitors.map((c) => h('tr', {}, h('td', {}, c.title), h('td', {}, formatRating(c.rating)), h('td', {}, formatCount(c.reviewsCount))))),
    ),
  );
}

/**
 * @param {object} business
 * @param {{openKeys: Set<string>, onInstagram: (handle: string) => Promise<void>}} options
 */
export function renderDetails(business, { openKeys, onInstagram }) {
  if (!business.maps) return [];
  return [
    googleSection(business, openKeys),
    websiteSection(business.website, openKeys),
    instagramSection(business, openKeys, onInstagram),
    competitorsSection(business, openKeys),
  ].filter(Boolean);
}
