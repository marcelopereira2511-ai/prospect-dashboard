// The call sheet, top to bottom: header, numbers, tags, questions. Pure DOM builders, no network.
import { h, externalLink } from './dom.js';
import { formatRating, formatCount, relativeDays } from './format.js';

const STEP_LABELS = { maps: 'Google Maps', reviews: 'Reviews', website: 'Website', instagram: 'Instagram' };
const STEP_STATES = {
  done: { icon: '✓', text: 'concluído' },
  running: { icon: '…', text: 'a decorrer' },
  failed: { icon: '!', text: 'falhou' },
  skipped: { icon: '–', text: 'não feito' },
  pending: { icon: '·', text: 'em espera' },
};
const TONE_GROUPS = [
  ['weak', 'Oportunidades'],
  ['good', 'Pontos fortes'],
  ['info', 'A saber'],
];

/** True while the search is still collecting data. */
export function isWorking(business) {
  return business.status === 'running' || Object.values(business.steps ?? {}).some((step) => step.status === 'running');
}

function stepItem(name, step = { status: 'pending' }) {
  const state = STEP_STATES[step.status] ?? STEP_STATES.pending;
  const reason = step.error ?? step.reason ?? step.note ?? null;
  return h(
    'li',
    { className: `step ${step.status}` },
    h('span', { className: 'step-icon', 'aria-hidden': 'true' }, state.icon),
    h('span', {}, h('strong', {}, STEP_LABELS[name]), h('span', { className: 'sr-only' }, ` ${state.text}`), reason ? h('small', {}, reason) : null),
  );
}

const stepItems = (business) => Object.keys(STEP_LABELS).map((name) => stepItem(name, business.steps?.[name]));

/** The live progress card while searching, or the error banner when the search failed. */
export function renderProgress(business) {
  if (isWorking(business)) {
    return h(
      'section',
      { className: 'card progress' },
      h('h2', {}, 'A pesquisar…'),
      h('p', { className: 'muted' }, 'Demora cerca de um minuto. O que já apareceu pode ser lido desde já.'),
      h('ul', { className: 'steps' }, ...stepItems(business)),
    );
  }
  if (business.status === 'failed') {
    return h('div', { className: 'banner error', role: 'alert' }, business.error ?? 'A pesquisa falhou.');
  }
  return null;
}

/** Which sources were used, and why one was left out. Shown once the search is over. */
export function renderSources(business) {
  if (isWorking(business) || !business.maps) return null;
  return h('section', { className: 'sources' }, h('h3', {}, 'Fontes desta ficha'), h('ul', { className: 'steps compact' }, ...stepItems(business)));
}

function phoneLink(phone) {
  const digits = phone.replace(/[^+\d]/g, '');
  return digits ? h('a', { href: `tel:${digits}` }, phone) : h('span', {}, phone);
}

function matchWarning(business) {
  const { maps } = business;
  if (maps.matchConfidence !== 'low') return null;
  const others = (maps.candidates ?? []).filter((c) => c.placeId !== maps.placeId);
  return h(
    'div',
    { className: 'banner', role: 'note' },
    h('strong', {}, `Não tenho a certeza de que é esta barbearia (procuraste "${business.name}"). `),
    'Confirma pela morada antes de ligar.',
    others.length > 0 ? h('ul', {}, ...others.map((c) => h('li', {}, `${c.title} · ${c.address}`))) : null,
  );
}

export function renderHeader(business) {
  const { maps } = business;
  if (!maps) {
    return h('header', { className: 'sheet-head' }, h('h1', {}, business.name), h('p', { className: 'muted' }, business.city));
  }
  const contacts = [
    maps.phone ? phoneLink(maps.phone) : null,
    maps.website ? externalLink(maps.website, 'Website') : null,
    maps.mapsUrl ? externalLink(maps.mapsUrl, 'Google Maps') : null,
  ].filter(Boolean);
  return h(
    'header',
    { className: 'sheet-head' },
    h('h1', {}, maps.title),
    h('p', { className: 'muted' }, [maps.category, maps.address].filter(Boolean).join(' · ')),
    contacts.length > 0 ? h('p', { className: 'contacts' }, ...contacts.flatMap((node, i) => (i === 0 ? [node] : [' · ', node]))) : null,
    matchWarning(business),
  );
}

function tile(label, value, hint, wide = false) {
  return h(
    'div',
    { className: `tile${wide ? ' wide' : ''}` },
    h('span', { className: 'tile-value' }, value),
    h('span', { className: 'tile-label' }, label),
    hint ? h('span', { className: 'tile-hint' }, hint) : null,
  );
}

function instagramHint(business) {
  if (business.instagram) return `@${business.instagram.handle} · seguidores`;
  return business.instagramMissing ? 'não encontrado' : 'a ver…';
}

export function renderNumbers(business) {
  const { maps, reviews, instagram, diagnosis } = business;
  if (!maps) return null;
  const tiles = [
    tile('Nota no Google', formatRating(maps.rating), `${formatCount(maps.reviewsCount)} reviews`),
    tile('Última review', reviews?.lastReviewAt ? relativeDays(reviews.lastReviewAt) : '—', reviews ? `${reviews.recent90d} nos últimos 90 dias` : 'não lida'),
    tile('Instagram', instagram ? formatCount(instagram.followers) : '—', instagramHint(business)),
    tile('Último post', instagram?.lastPostAt ? relativeDays(instagram.lastPostAt) : '—', instagram ? `${instagram.postsLast90d} posts em 90 dias` : null),
  ];
  if (diagnosis?.age) {
    tiles.push(tile('Atividade online desde', String(new Date(diagnosis.age.since).getUTCFullYear()), `estimativa: ${diagnosis.age.source}`));
  }
  return h('section', { className: 'tiles', 'aria-label': 'Números principais' }, ...tiles);
}

export function renderTags(business) {
  const tags = business.diagnosis?.tags ?? [];
  if (tags.length === 0) return null;
  const groups = TONE_GROUPS.map(([tone, title]) => [tone, title, tags.filter((t) => t.tone === tone)]).filter(([, , list]) => list.length > 0);
  return h(
    'section',
    { className: 'tag-groups' },
    ...groups.map(([tone, title, list]) =>
      h(
        'div',
        { className: 'tag-group' },
        h('h3', {}, title),
        h('ul', { className: 'chips' }, ...list.map((tag) => h('li', { className: `chip ${tone}` }, h('strong', {}, tag.label), h('small', {}, tag.detail)))),
      ),
    ),
  );
}

function questionList(points, working) {
  if (points.length > 0) {
    return h(
      'ol',
      { className: 'question-list' },
      ...points.map((point) => h('li', {}, h('p', { className: 'obs' }, point.observation), h('p', { className: 'ask' }, point.question))),
    );
  }
  return h('p', { className: 'empty' }, working ? 'A preparar…' : 'Não encontrei pontos fracos claros. Abre a conversa com os pontos fortes.');
}

export function renderQuestions(business) {
  if (!business.maps) return null;
  const { points = [], strengths = [] } = business.diagnosis ?? {};
  return h(
    'section',
    { className: 'card questions' },
    h('h2', {}, 'Perguntas para a chamada'),
    h('p', { className: 'hint' }, 'Factos de fontes públicas. Confirma-os na chamada e pergunta em vez de afirmar.'),
    questionList(points, isWorking(business)),
    strengths.length > 0
      ? h('div', { className: 'openers' }, h('h3', {}, 'Para abrir a conversa'), h('ul', {}, ...strengths.map((s) => h('li', {}, s.text))))
      : null,
  );
}
