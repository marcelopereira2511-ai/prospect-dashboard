// Pure formatting helpers (no DOM), shared by the pages and covered by tests in lib/format.test.js.

const DAY_MS = 86_400_000;
const DAYS_IN_MONTH = 30;
const DAYS_IN_YEAR = 365;

export const OUTCOME_LABELS = Object.freeze({
  interested: 'Interessado',
  callback: 'Ligar mais tarde',
  declined: 'Recusou',
  no_answer: 'Não atendeu',
});

/** 75 -> "01:15" */
export function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** "hoje", "ontem", "há 5 dias", "há 3 meses", "há 2 anos". Returns "—" for a missing or invalid date. */
export function relativeDays(iso, now = Date.now()) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '—';
  const days = Math.floor((now - time) / DAY_MS);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  if (days < DAYS_IN_MONTH) return `há ${days} dias`;
  if (days < DAYS_IN_YEAR) {
    const months = Math.floor(days / DAYS_IN_MONTH);
    return `há ${months} ${months === 1 ? 'mês' : 'meses'}`;
  }
  const years = Math.floor(days / DAYS_IN_YEAR);
  return `há ${years} ${years === 1 ? 'ano' : 'anos'}`;
}

/** 4.6 -> "4,6" */
export function formatRating(rating) {
  return typeof rating === 'number' ? rating.toFixed(1).replace('.', ',') : '—';
}

/** 1200 -> "1200" with the Portuguese thousands separator */
export function formatCount(value) {
  return Number.isFinite(value) ? value.toLocaleString('pt-PT') : '—';
}

/** 0.456 -> "46%" */
export function formatPercent(rate) {
  return Number.isFinite(rate) ? `${Math.round(rate * 100)}%` : '—';
}

/** Pluralises a Portuguese noun: plural(1, "oportunidade") -> "1 oportunidade", plural(3, ...) -> "3 oportunidades" */
export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
