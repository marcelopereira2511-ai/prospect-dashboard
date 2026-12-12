// Immutable edits on the script draft used by the editor. Pure: no DOM, so it is tested in Node.

export const LINE_TYPE_LABELS = Object.freeze({
  say: 'Frase',
  cue: 'Indicação (pausa…)',
  note: 'Nota no ecrã',
  if: 'Se… (resposta)',
  list: 'Lista de perguntas',
});

/** [value of `when`, label]. An empty value means "always". */
export const CONDITION_OPTIONS = Object.freeze([
  ['', 'Sempre'],
  ['lembretes', 'Só se o template faz lembretes'],
  ['!lembretes', 'Só se o template não faz lembretes'],
  ['dominioIncluido', 'Só se o domínio está incluído'],
  ['!dominioIncluido', 'Só se o domínio não está incluído'],
  ['duasHoras', 'Fecho: há duas horas para propor'],
  ['umaHora', 'Fecho: há só uma hora'],
  ['semIntervalo', 'Fecho: sem pausa conhecida'],
]);

/** "steps.2.blocks.0.text" -> ["steps", 2, "blocks", 0, "text"] */
export function parsePath(path) {
  return String(path).split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

export function getIn(object, path) {
  return path.reduce((node, key) => node?.[key], object);
}

/** A copy of `object` with the value at `path` replaced. The original is never changed. */
export function setIn(object, path, value) {
  if (path.length === 0) return value;
  const [key, ...rest] = path;
  const next = setIn(object?.[key], rest, value);
  if (Array.isArray(object)) return object.map((item, index) => (index === key ? next : item));
  return { ...object, [key]: next };
}

export function newLine(type = 'say') {
  if (type === 'list') return { type, items: [] };
  if (type === 'if') return { type, label: 'Se ', text: '' };
  return { type, text: '' };
}

export function addLine(draft, listPath, type = 'say') {
  return setIn(draft, listPath, [...(getIn(draft, listPath) ?? []), newLine(type)]);
}

export function removeLine(draft, listPath, index) {
  return setIn(draft, listPath, getIn(draft, listPath).filter((_, i) => i !== index));
}

/** Moves a line up (delta -1) or down (delta 1). Out of range does nothing. */
export function moveLine(draft, listPath, index, delta) {
  const list = getIn(draft, listPath);
  const target = index + delta;
  if (target < 0 || target >= list.length) return draft;
  return setIn(draft, listPath, list.map((line, i) => (i === index ? list[target] : i === target ? list[index] : line)));
}

/** "Uma pergunta por linha": blank lines are ignored. */
export function itemsFromText(text) {
  return String(text ?? '').split('\n').map((item) => item.trim()).filter(Boolean);
}

/** Changes the kind of a line and keeps its text (a list becomes one line per question, and back). */
export function changeLineType(line, type) {
  const text = line.type === 'list' ? (line.items ?? []).join('\n') : line.text ?? '';
  const base = { type, ...(line.when && { when: line.when }) };
  if (type === 'list') return { ...base, items: itemsFromText(text) };
  const flat = text.replace(/\s*\n\s*/g, ' ');
  if (type === 'if') return { ...base, label: line.label ?? 'Se ', text: flat };
  return { ...base, text: flat };
}

/** Sets or clears ("" = always) the condition of a line. */
export function setWhen(line, when) {
  const { when: _previous, ...rest } = line;
  return when ? { ...rest, when } : rest;
}

/** Puts `token` where the cursor is (replacing a selection) and says where the cursor goes after it. */
export function insertToken(value, start, end, token) {
  return { value: `${value.slice(0, start)}${token}${value.slice(end)}`, caret: start + token.length };
}

export function isDirty(current, saved) {
  return JSON.stringify(current) !== JSON.stringify(saved);
}
