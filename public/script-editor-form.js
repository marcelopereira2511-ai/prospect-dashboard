// Form builders for the script editor. Each input carries the path of the value it edits
// (data-path), so the editor updates its draft with a single event listener.
import { h } from './dom.js';
import { BRANCHES } from './call-script.js';
import { LIMITS } from './script-validate.js';
import { LINE_TYPE_LABELS, CONDITION_OPTIONS } from './script-draft.js';

function selectBox(options, value, props) {
  const select = h('select', props, ...options.map(([optionValue, label]) => h('option', { value: optionValue }, label)));
  select.value = value;
  return select;
}

function toolButton(action, label, listPath, index, { disabled = false, aria = label } = {}) {
  return h(
    'button',
    { type: 'button', className: 'secondary small', 'data-action': action, 'data-list': listPath, 'data-index': String(index), disabled, 'aria-label': aria },
    label,
  );
}

function lineEditor(line, listPath, index, count) {
  const path = `${listPath}.${index}`;
  const n = index + 1;
  const isList = line.type === 'list';
  const textarea = h('textarea', {
    rows: isList ? Math.max(3, (line.items?.length ?? 0) + 1) : 2,
    value: isList ? (line.items ?? []).join('\n') : line.text ?? '',
    'data-path': `${path}.${isList ? 'items' : 'text'}`,
    ...(isList && { 'data-kind': 'items' }),
    'aria-label': isList ? `Perguntas da linha ${n}` : `Texto da linha ${n}`,
  });
  return h(
    'div',
    { className: `line-editor type-${line.type}` },
    h(
      'div',
      { className: 'line-tools' },
      selectBox(Object.entries(LINE_TYPE_LABELS), line.type, { 'data-action': 'type', 'data-line': path, 'aria-label': `Tipo da linha ${n}` }),
      selectBox(CONDITION_OPTIONS, line.when ?? '', { 'data-action': 'when', 'data-line': path, 'aria-label': `Quando mostrar a linha ${n}` }),
      h(
        'span',
        { className: 'line-move' },
        toolButton('move-up', '↑', listPath, index, { disabled: index === 0, aria: `Subir a linha ${n}` }),
        toolButton('move-down', '↓', listPath, index, { disabled: index === count - 1, aria: `Descer a linha ${n}` }),
        toolButton('remove', 'Apagar', listPath, index, { disabled: count === 1, aria: `Apagar a linha ${n}` }),
      ),
    ),
    line.type === 'if'
      ? h('input', { type: 'text', value: line.label ?? '', maxLength: LIMITS.label, placeholder: 'Se …', 'data-path': `${path}.label`, 'aria-label': `Condição da linha ${n}` })
      : null,
    textarea,
    isList ? h('p', { className: 'hint' }, 'Uma pergunta por linha.') : null,
  );
}

function linesEditor(lines, listPath) {
  return h(
    'div',
    { className: 'lines-editor' },
    ...lines.map((line, index) => lineEditor(line, listPath, index, lines.length)),
    h(
      'button',
      { type: 'button', className: 'secondary small add-line', 'data-action': 'add', 'data-list': listPath, disabled: lines.length >= LIMITS.lines },
      '+ Acrescentar linha',
    ),
  );
}

function titleInput(value, path, aria) {
  return h('input', { type: 'text', className: 'title-input', value: value ?? '', maxLength: LIMITS.title, 'data-path': path, 'aria-label': aria });
}

export function stepEditor(step, index) {
  const base = `steps.${index}`;
  const body = step.branches
    ? Object.entries(BRANCHES).map(([key, label]) =>
        h('div', { className: 'branch-editor' }, h('h3', {}, label), linesEditor(step.branches[key] ?? [], `${base}.branches.${key}`)),
      )
    : [linesEditor(step.blocks ?? [], `${base}.blocks`)];
  return h(
    'section',
    { className: 'card step-editor', 'data-section': `step-${index}` },
    h('div', { className: 'editor-head' }, h('span', { className: 'step-number' }, String(index + 1)), titleInput(step.title, `${base}.title`, `Título do passo ${index + 1}`)),
    ...body,
  );
}

export function objectionEditor(objection, index) {
  return h(
    'section',
    { className: 'card step-editor', 'data-section': `objection-${index}` },
    h('div', { className: 'editor-head' }, h('span', { className: 'mini-title' }, 'Botão'), titleInput(objection.label, `objections.${index}.label`, `Nome do botão da objeção ${index + 1}`)),
    linesEditor(objection.blocks ?? [], `objections.${index}.blocks`),
  );
}

export function ruleEditor(rule) {
  return h(
    'section',
    { className: 'card', 'data-section': 'rule' },
    h('h3', {}, 'Regra das objeções'),
    h('p', { className: 'hint' }, 'Aparece por baixo de cada resposta.'),
    h('textarea', { rows: 2, value: rule ?? '', maxLength: LIMITS.rule, 'data-path': 'objectionRule', 'aria-label': 'Regra das objeções' }),
  );
}

function settingRow(name, checked, label, hint) {
  return h(
    'label',
    { className: 'setting-row' },
    h('input', { type: 'checkbox', checked, 'data-setting': name }),
    h('span', {}, h('strong', {}, label), h('small', {}, hint)),
  );
}

export function settingsEditor(settings) {
  return h(
    'section',
    { className: 'card', 'data-section': 'settings' },
    h('h2', {}, 'Definições'),
    settingRow('lembretes', settings.lembretes, 'O template faz lembretes?', 'Só com isto ligado o passo 5 diz que os clientes recebem um lembrete antes.'),
    settingRow('dominioIncluido', settings.dominioIncluido, 'O preço inclui o domínio?', 'Ligado: a objeção Preço diz "valor único". Desligado: diz "mais o domínio por ano".'),
  );
}
