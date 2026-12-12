// The script editor page: edit the text step by step, preview it with a real sheet, and save.
import { h, api } from './dom.js';
import { plural } from './format.js';
import {
  TEMPLATE_FIELDS, BRANCHES, buildCard, closingSlots, templateValues, scriptFlags, stepBlocks, objectionBlocks,
} from './call-script.js';
import { validateScript } from './script-validate.js';
import {
  parsePath, getIn, setIn, addLine, removeLine, moveLine, changeLineType, setWhen, itemsFromText, insertToken, isDirty,
} from './script-draft.js';
import { stepEditor, objectionEditor, ruleEditor, settingsEditor } from './script-editor-form.js';
import { renderBlock } from './script-render.js';

const MAX_ERRORS_SHOWN = 30;
const $ = (id) => document.getElementById(id);
const els = {
  form: $('editor-form'),
  version: $('script-version'),
  save: $('save'),
  status: $('save-status'),
  errors: $('errors'),
  fields: $('field-buttons'),
  previewSelect: $('preview-business'),
  preview: $('preview'),
};

let saved = null; // what the server has: { script, settings }
let draft = null;
let draftSettings = null;
let section = 'step-0';
let lastField = null;
let previewBusiness = null;
let previewBranch = 'sem';
let saving = false;

const isChanged = () => Boolean(saved) && (isDirty(draft, saved.script) || isDirty(draftSettings, saved.settings));

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle('error', isError);
}

function showErrors(errors) {
  els.errors.replaceChildren(...errors.slice(0, MAX_ERRORS_SHOWN).map((error) => h('li', {}, error)));
  els.errors.hidden = errors.length === 0;
}

function renderForm(focusSelector = null) {
  els.form.replaceChildren(
    settingsEditor(draftSettings),
    h('h2', { className: 'editor-section-title' }, 'Passos'),
    ...draft.steps.map((step, index) => stepEditor(step, index)),
    h('h2', { className: 'editor-section-title' }, 'Objeções'),
    ...draft.objections.map((objection, index) => objectionEditor(objection, index)),
    ruleEditor(draft.objectionRule),
  );
  if (focusSelector) els.form.querySelector(focusSelector)?.focus();
}

/** Validation, the save button and the preview, after any change. */
function refresh() {
  const errors = validateScript(draft);
  showErrors(errors);
  const changed = isChanged();
  els.save.disabled = saving || !changed || errors.length > 0;
  if (!saving) {
    if (errors.length > 0) setStatus(`${plural(errors.length, 'erro', 'erros')} por corrigir antes de gravar.`, true);
    else setStatus(changed ? 'Alterações por gravar.' : 'Tudo gravado.');
  }
  renderPreview();
}

/* ---------- Preview ---------- */

function previewContext() {
  const now = new Date();
  const closing = closingSlots(previewBusiness?.maps?.openingHours ?? [], now);
  const values = previewBusiness
    ? templateValues({ card: buildCard(previewBusiness, previewBusiness.callCard ?? {}, now), pain: previewBusiness.pain ?? '', closing })
    : {};
  return { values, flags: scriptFlags(draftSettings, closing) };
}

function branchToggle() {
  return h(
    'div',
    { className: 'branch-toggle', role: 'group', 'aria-label': 'Ramo na pré-visualização' },
    ...Object.entries(BRANCHES).map(([value, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(previewBranch === value), onclick: () => { previewBranch = value; renderPreview(); } }, label),
    ),
  );
}

function previewParts(flags) {
  const [kind, rawIndex] = section.split('-');
  const index = Number(rawIndex);
  if (kind === 'step' && draft.steps[index]) {
    const step = draft.steps[index];
    const all = step.branches ? step.branches[previewBranch] ?? [] : step.blocks ?? [];
    return { title: `${index + 1} · ${step.title}`, toggle: step.branches ? branchToggle() : null, blocks: stepBlocks(step, { branch: previewBranch, flags }), total: all.length };
  }
  if (kind === 'objection' && draft.objections[index]) {
    const objection = draft.objections[index];
    return { title: `Objeção: ${objection.label}`, blocks: objectionBlocks(objection, flags), total: objection.blocks?.length ?? 0, rule: true };
  }
  return { title: 'Regra das objeções', blocks: [], total: 0, rule: true };
}

function renderPreview() {
  try {
    const { values, flags } = previewContext();
    const parts = previewParts(flags);
    const hidden = parts.total - parts.blocks.length;
    // replaceChildren would print "null" as text, so empty parts are dropped first.
    els.preview.replaceChildren(
      ...[
        h('p', { className: 'step-title' }, parts.title),
        parts.toggle,
        ...parts.blocks.map((block) => renderBlock(block, values)),
        parts.rule ? h('p', { className: 'objection-rule' }, draft.objectionRule) : null,
        hidden > 0 ? h('p', { className: 'hint' }, `${plural(hidden, 'linha escondida', 'linhas escondidas')} pelas condições.`) : null,
      ].filter(Boolean),
    );
  } catch {
    els.preview.replaceChildren(h('p', { className: 'status error' }, 'Não consigo pré-visualizar esta secção enquanto tiver erros.'));
  }
}

async function choosePreviewBusiness(id) {
  if (!id) {
    previewBusiness = null;
    renderPreview();
    return;
  }
  try {
    previewBusiness = (await api('GET', `/api/businesses/${encodeURIComponent(id)}`)).business;
  } catch (error) {
    previewBusiness = null;
    setStatus(`Não consegui abrir a ficha: ${error.message}`, true);
  }
  renderPreview();
}

async function loadPreviewBusinesses() {
  try {
    const { businesses } = await api('GET', '/api/businesses');
    const usable = businesses.filter((b) => b.status === 'done');
    els.previewSelect.append(...usable.map((b) => h('option', { value: b.id }, `${b.maps?.title ?? b.name} · ${b.city}`)));
    if (usable[0]) {
      els.previewSelect.value = usable[0].id;
      await choosePreviewBusiness(usable[0].id);
    }
  } catch {
    // Without Supabase the preview still works, with empty fields.
  }
}

/* ---------- Editing ---------- */

function onInput(event) {
  const { target } = event;
  if (target.dataset.setting || !target.dataset.path) return;
  const value = target.dataset.kind === 'items' ? itemsFromText(target.value) : target.value;
  draft = setIn(draft, parsePath(target.dataset.path), value);
  refresh();
}

function onChange(event) {
  const { target } = event;
  if (target.dataset.setting) {
    draftSettings = { ...draftSettings, [target.dataset.setting]: target.checked };
    refresh();
    return;
  }
  if (!target.dataset.line) return;
  const linePath = parsePath(target.dataset.line);
  if (target.dataset.action === 'type') {
    draft = setIn(draft, linePath, changeLineType(getIn(draft, linePath), target.value));
    renderForm(`[data-action="type"][data-line="${target.dataset.line}"]`);
  } else if (target.dataset.action === 'when') {
    draft = setIn(draft, linePath, setWhen(getIn(draft, linePath), target.value));
  }
  refresh();
}

function onClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const list = button.dataset.list;
  const listPath = parsePath(list);
  const index = Number(button.dataset.index);
  const lineButton = (action, at) => `[data-action="${action}"][data-list="${list}"][data-index="${at}"]`;
  switch (button.dataset.action) {
    case 'add':
      draft = addLine(draft, listPath);
      renderForm(`[data-path="${list}.${getIn(draft, listPath).length - 1}.text"]`);
      break;
    case 'remove':
      draft = removeLine(draft, listPath, index);
      renderForm(`[data-action="add"][data-list="${list}"]`);
      break;
    case 'move-up':
      draft = moveLine(draft, listPath, index, -1);
      renderForm(lineButton('move-up', Math.max(0, index - 1)));
      break;
    case 'move-down':
      draft = moveLine(draft, listPath, index, 1);
      renderForm(lineButton('move-down', index + 1));
      break;
    default:
      return;
  }
  refresh();
}

function onFocusIn(event) {
  const sectionElement = event.target.closest('[data-section]');
  const name = sectionElement?.dataset.section;
  if (name && name !== 'settings' && name !== section) {
    section = name;
    renderPreview();
  }
  if (event.target.closest('.line-editor') && event.target.matches('textarea, input[type="text"]')) lastField = event.target;
}

function insertField(field) {
  if (!lastField || !els.form.contains(lastField)) {
    setStatus('Clica primeiro na frase onde queres pôr o campo.', true);
    return;
  }
  const { value, caret } = insertToken(lastField.value, lastField.selectionStart ?? lastField.value.length, lastField.selectionEnd ?? lastField.value.length, `[${field}]`);
  lastField.value = value;
  lastField.focus();
  lastField.setSelectionRange(caret, caret);
  lastField.dispatchEvent(new Event('input', { bubbles: true }));
}

function renderFieldButtons() {
  els.fields.replaceChildren(
    ...TEMPLATE_FIELDS.map((field) =>
      // mousedown is cancelled so the cursor stays in the sentence being edited.
      h('button', { type: 'button', className: 'secondary small', onmousedown: (event) => event.preventDefault(), onclick: () => insertField(field) }, `[${field}]`),
    ),
  );
}

/* ---------- Saving ---------- */

async function save() {
  if (saving || !isChanged() || validateScript(draft).length > 0) return;
  saving = true;
  els.save.disabled = true;
  setStatus('A gravar…');
  try {
    if (isDirty(draft, saved.script)) {
      const { script } = await api('PUT', '/api/script', { script: draft });
      saved = { ...saved, script };
      draft = script;
    }
    if (isDirty(draftSettings, saved.settings)) {
      const { settings } = await api('PUT', '/api/settings', { settings: draftSettings });
      saved = { ...saved, settings };
      draftSettings = settings;
    }
    saving = false;
    renderForm();
    refresh();
    const time = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    setStatus(`Gravado às ${time}. As fichas já abertas mostram o texto novo depois de recarregar a página.`);
  } catch (error) {
    saving = false;
    refresh();
    setStatus(error.message, true);
    if (error.errors?.length) showErrors(error.errors);
  }
}

async function init() {
  renderFieldButtons();
  try {
    const data = await api('GET', '/api/script');
    saved = { script: data.script, settings: data.settings };
    draft = structuredClone(data.script);
    draftSettings = { ...data.settings };
    els.version.textContent = data.script.version;
  } catch (error) {
    els.form.replaceChildren(h('div', { className: 'banner error', role: 'alert' }, error.message));
    return;
  }
  renderForm();
  refresh();
  els.form.addEventListener('input', onInput);
  els.form.addEventListener('change', onChange);
  els.form.addEventListener('click', onClick);
  els.form.addEventListener('focusin', onFocusIn);
  els.save.addEventListener('click', save);
  els.previewSelect.addEventListener('change', () => choosePreviewBusiness(els.previewSelect.value));
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      save();
    }
  });
  window.addEventListener('beforeunload', (event) => {
    if (!isChanged()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  loadPreviewBusinesses();
}

init();
