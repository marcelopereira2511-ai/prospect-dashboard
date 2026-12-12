// Turns the collected data into tags, strengths and call questions.
// Rules of the playbook: state only facts we actually observed, and prefer an open question
// ("como marcam hoje?") over a claim. Missing data never produces a tag.
import { summarizeCompetitors } from './maps.js';
import { findBookingProvider } from './website.js';

const DAY_MS = 86_400_000;
const FEW_REVIEWS = 30;
const MANY_REVIEWS = 150;
const BELOW_MEDIAN_RATIO = 0.5;
const MIN_REVIEWS_FOR_RATING = 10;
const LOW_RATING = 4.3;
const HIGH_RATING = 4.7;
const MIN_FETCHED_FOR_REPLIES = 10;
const SILENT_BELOW = 0.2;
const REPLIES_ABOVE = 0.6;
const UNANSWERED_LOW_MIN = 2;
const STALE_REVIEW_DAYS = 180;
const ACTIVE_RECENT_REVIEWS = 5;
const FEW_PHOTOS = 10;
const IG_STALE_DAYS = 60;
const IG_ACTIVE_DAYS = 21;
const IG_ACTIVE_POSTS = 6;
const MAX_POINTS = 6;
const MIN_SOURCES_FOR_STRONG_CLAIM = 2;

/** Order in which the questions are suggested: the booking story first. */
const POINT_PRIORITY = [
  'closed', 'no-booking', 'no-website', 'social-only-website', 'website-down', 'owner-silent',
  'unanswered-low-stars', 'instagram-stale', 'no-link-in-bio', 'unclaimed', 'few-reviews',
  'few-photos', 'reviews-stale', 'rating-low',
];

const weak = (id, label, detail, observation, question) => ({
  tag: { id, tone: 'weak', label, detail },
  point: { tagId: id, observation, question },
});
const good = (id, label, detail, text) => ({ tag: { id, tone: 'good', label, detail }, strength: { tagId: id, text } });
const info = (id, label, detail) => ({ tag: { id, tone: 'info', label, detail } });

const percent = (rate) => Math.round(rate * 100);

function closedRule({ maps }) {
  if (!maps.permanentlyClosed) return [];
  return [weak('closed', 'Encerrada no Google', 'O Google mostra o negócio como encerrado definitivamente.',
    'O Google mostra este negócio como encerrado.', 'Continuam em atividade?')];
}

function bookingRule({ maps, website, instagram, checked }) {
  const igUrl = instagram?.externalUrl ?? '';
  const provider = website?.bookingProvider ?? findBookingProvider(`${maps.bookingLinks.join(' ')} ${igUrl}`);
  const hasBooking = maps.bookingLinks.length > 0 || website?.hasBooking === true || findBookingProvider(igUrl) !== null;

  if (hasBooking) {
    return [good('has-booking', 'Já tem marcação online', provider ? `Plataforma: ${provider}` : 'Encontrada no website ou nas ligações',
      'Já tem marcação online. Pergunta como está a correr, em vez de apresentar a tua.')];
  }
  const detail = `Não encontrei marcação online (verificado em: ${checked.join(', ')}).`;
  if (checked.length < MIN_SOURCES_FOR_STRONG_CLAIM) return [info('no-booking', 'Marcação online não confirmada', detail)];
  return [weak('no-booking', 'Sem marcação online', detail,
    'Não encontrei marcação online no Google, no website nem no Instagram.',
    'Como é que os clientes marcam hoje: por telefone, WhatsApp ou Instagram?')];
}

function websiteRule({ website }) {
  if (!website) return [];
  if (website.kind === 'none') {
    return [weak('no-website', 'Sem website', 'O Google não tem website para este negócio.',
      'Não tem website no Google.', 'Quando alguém procura a barbearia no Google, o que é que encontra para ver os serviços e marcar?')];
  }
  if (website.kind === 'social') {
    return [weak('social-only-website', 'Só tem página social', `O "website" é ${website.url}`,
      'O website indicado é só uma página de rede social ou de links.', 'Os clientes conseguem ver preços e marcar a partir daí?')];
  }
  if (website.reachable === false) {
    const detail = website.statusCode ? `Resposta com código ${website.statusCode}.` : 'Não foi possível abrir a página.';
    return [weak('website-down', 'Website não abre', detail,
      'Não consegui abrir o website indicado no Google.', 'O site está a funcionar do vosso lado?')];
  }
  if (website.reachable === true && !website.hasPrices) {
    return [info('website-no-prices', 'Website sem preços visíveis', 'Não encontrei preços na página inicial.')];
  }
  return [];
}

function reviewCountRule({ maps, comp }) {
  const count = maps.reviewsCount;
  const median = comp?.medianReviews ?? 0;
  const detail = comp ? `${count} reviews · mediana da zona: ${median}` : `${count} reviews`;
  if (count < FEW_REVIEWS || (median > 0 && count < median * BELOW_MEDIAN_RATIO)) {
    const observation = comp
      ? `Tem ${count} reviews no Google; nas barbearias da zona a mediana é ${median}.`
      : `Tem ${count} reviews no Google.`;
    return [weak('few-reviews', 'Poucas reviews', detail, observation, 'Costumam pedir aos clientes que deixem review depois do corte?')];
  }
  // "Many" is relative: never praise the count when the neighbourhood median is higher.
  if (count >= MANY_REVIEWS && (!comp || count > median)) {
    return [good('many-reviews', 'Muitas reviews', detail, `${count} reviews${maps.rating ? ` com nota ${maps.rating}` : ''}: o trabalho fala por si.`)];
  }
  return [];
}

function ratingRule({ maps }) {
  if (maps.rating === null || maps.reviewsCount < MIN_REVIEWS_FOR_RATING) return [];
  if (maps.rating < LOW_RATING) {
    return [weak('rating-low', 'Nota baixa', `${maps.rating} estrelas`, `A nota no Google é ${maps.rating}.`,
      'O que é que os clientes mais elogiam e o que é que mais criticam?')];
  }
  if (maps.rating >= HIGH_RATING) {
    return [good('rating-high', 'Nota excelente', `${maps.rating} estrelas`, `Nota ${maps.rating} no Google.`)];
  }
  return [];
}

function ownerReplyRules({ reviews }) {
  if (!reviews || reviews.fetched < MIN_FETCHED_FOR_REPLIES || reviews.ownerReplyRate === null) return [];
  const detail = `${percent(reviews.ownerReplyRate)}% respondidas (últimas ${reviews.fetched})`;
  const out = [];
  if (reviews.ownerReplyRate < SILENT_BELOW) {
    out.push(weak('owner-silent', 'Dono não responde às reviews', detail,
      `O dono quase não responde às reviews (${percent(reviews.ownerReplyRate)}% respondidas).`,
      'Quem trata das reviews e das mensagens quando está com um cliente na cadeira?'));
  } else if (reviews.ownerReplyRate >= REPLIES_ABOVE) {
    out.push(good('owner-replies', 'Responde às reviews', detail, 'Responde à maioria das reviews, o que mostra cuidado com os clientes.'));
  }
  if (reviews.lowStarUnanswered >= UNANSWERED_LOW_MIN) {
    out.push(weak('unanswered-low-stars', 'Reviews negativas sem resposta', `${reviews.lowStarUnanswered} de 3 estrelas ou menos sem resposta`,
      `Há ${reviews.lowStarUnanswered} reviews de 3 estrelas ou menos sem resposta.`, 'Como lidam com um cliente que fica a meio caminho de satisfeito?'));
  }
  return out;
}

function reviewActivityRules({ reviews, daysSince }) {
  if (!reviews?.lastReviewAt) return [];
  const days = daysSince(reviews.lastReviewAt);
  if (days > STALE_REVIEW_DAYS) {
    return [weak('reviews-stale', 'Sem reviews recentes', `Última review há ${days} dias`,
      `A última review no Google foi há ${days} dias.`, 'O movimento tem estado igual ou mais calmo nos últimos meses?')];
  }
  if (reviews.recent90d >= ACTIVE_RECENT_REVIEWS) {
    return [good('reviews-active', 'Reviews recentes', `${reviews.recent90d} nos últimos 90 dias`, 'Continua a receber reviews com regularidade.')];
  }
  return [];
}

function googleProfileRules({ maps }) {
  const out = [];
  if (maps.unclaimed) {
    out.push(weak('unclaimed', 'Perfil Google por reclamar', 'O Google mostra "Reivindicar esta empresa".',
      'O perfil do Google ainda não foi reclamado pelo dono.', 'Quem gere o perfil do Google da barbearia?'));
  }
  if (maps.imagesCount !== null && maps.imagesCount < FEW_PHOTOS) {
    out.push(weak('few-photos', 'Poucas fotos', `${maps.imagesCount} fotos`, `Só tem ${maps.imagesCount} fotos no Google.`,
      'Quem tira e publica as fotos dos cortes?'));
  }
  return out;
}

function instagramRules({ instagram, instagramMissing, maps, website, daysSince }) {
  if (!instagram) {
    return instagramMissing
      ? [info('no-instagram', 'Instagram não encontrado', 'Não apareceu no website nem foi indicado. Pode existir.')]
      : [];
  }
  if (instagram.isPrivate) return [info('instagram-private', 'Instagram privado', 'Não consigo ver os posts.')];

  const out = [];
  if (instagram.lastPostAt) {
    const days = daysSince(instagram.lastPostAt);
    if (days > IG_STALE_DAYS) {
      out.push(weak('instagram-stale', 'Instagram parado', `Último post há ${days} dias`,
        `O último post no Instagram foi há ${days} dias.`, 'Quem trata do Instagram e das marcações?'));
    } else if (days <= IG_ACTIVE_DAYS && instagram.postsLast90d >= IG_ACTIVE_POSTS) {
      out.push(good('instagram-active', 'Instagram ativo', `${instagram.postsLast90d} posts nos últimos 90 dias`, 'Mantém o Instagram ativo.'));
    }
  }
  const hasBookingLink = findBookingProvider(instagram.externalUrl ?? '') !== null || maps.bookingLinks.length > 0 || website?.hasBooking;
  if (!instagram.externalUrl && !hasBookingLink) {
    out.push(weak('no-link-in-bio', 'Sem link na bio', 'O Instagram não tem nenhum link.',
      'O Instagram não tem link na bio.', 'Quando alguém vê o Instagram e quer marcar, o que faz?'));
  }
  return out;
}

const RULES = [closedRule, bookingRule, websiteRule, reviewCountRule, ratingRule, ownerReplyRules,
  reviewActivityRules, googleProfileRules, instagramRules];

function estimateAge(reviews, instagram) {
  const candidates = [
    reviews?.complete && reviews.firstReviewAt ? { since: reviews.firstReviewAt, source: 'primeira review no Google' } : null,
    instagram?.joinedAt ? { since: instagram.joinedAt, source: 'conta de Instagram criada' } : null,
  ].filter(Boolean);
  if (candidates.length === 0) return null;
  const earliest = candidates.reduce((a, b) => (Date.parse(a.since) <= Date.parse(b.since) ? a : b));
  return { ...earliest, label: `Atividade online desde ${new Date(earliest.since).getUTCFullYear()} (${earliest.source})` };
}

const EMPTY = Object.freeze({ tags: [], strengths: [], points: [], age: null, competitors: null, checked: [] });

/**
 * @param {{maps: object|null, competitors?: object[], reviews?: object|null, website?: object|null,
 *          instagram?: object|null, instagramMissing?: boolean}} data
 * @param {Date} [now]
 */
export function buildDiagnosis(data, now = new Date()) {
  const { maps = null, competitors = [], reviews = null, website = null, instagram = null, instagramMissing = false } = data ?? {};
  if (!maps) return { ...EMPTY };

  const websiteScraped = website?.kind === 'own' && website.statusCode !== null;
  const checked = ['Google', websiteScraped ? 'website' : null, instagram ? 'Instagram' : null].filter(Boolean);
  const ctx = {
    maps, website, reviews, instagram, instagramMissing, checked,
    comp: summarizeCompetitors(competitors),
    daysSince: (iso) => Math.floor((now.getTime() - Date.parse(iso)) / DAY_MS),
  };

  const entries = RULES.flatMap((rule) => rule(ctx));
  const rank = (id) => (POINT_PRIORITY.includes(id) ? POINT_PRIORITY.indexOf(id) : POINT_PRIORITY.length);
  return {
    tags: entries.map((e) => e.tag),
    strengths: entries.filter((e) => e.strength).map((e) => e.strength),
    points: entries.filter((e) => e.point).map((e) => e.point).sort((a, b) => rank(a.tagId) - rank(b.tagId)).slice(0, MAX_POINTS),
    age: estimateAge(reviews, instagram),
    competitors: ctx.comp,
    checked,
  };
}
