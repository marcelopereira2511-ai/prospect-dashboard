// The "Chamada" tab: the cheat card, the script one step at a time, and the objection answers.
// It never touches the right-hand column, so switching tabs cannot stop a recording.
import { h } from './dom.js';
import {
  BRANCHES, BRANCH_STEP_IDS, buildCard, closingSlots, templateValues, scriptFlags, stepBlocks, objectionBlocks,
} from './call-script.js';
import { renderBlock } from './script-render.js';

const BRANCH_STEPS = new Set(BRANCH_STEP_IDS);
const CARD_VALUE_MAX = 200;
const CARD_ROWS = [
  { id: 'barbearia', keys: ['barbearia'], label: 'Barbearia' },
  { id: 'nome', keys: ['nome'], label: 'Nome', placeholder: 'Preenche na chamada' },
  { id: 'elogio', keys: ['elogio'], label: 'Elogio' },
  { id: 'ramo', keys: ['ramo', 'plataforma'], label: 'Ramo · plataforma' },
  { id: 'intervalo', keys: ['intervalo'], label: 'Intervalo' },
];
const yesNo = (on) => (on ? 'sim' : 'não');

const flagChip = (flag) => h('span', { className: `flag${flag === 'a confirmar' ? ' confirm' : ''}` }, flag);

function rowValue(row, card) {
  const text = row.id === 'ramo' ? `${BRANCHES[card.ramo.value]} · ${card.plataforma.value}` : card[row.keys[0]].value;
  return text ? h('span', { className: 'cola-value' }, text) : h('mark', { className: 'field-missing' }, 'vazio');
}

function rowFlags(row, card) {
  const flags = new Set(row.keys.flatMap((key) => card[key].flags));
  if (row.keys.some((key) => card[key].edited)) flags.add('editado');
  return [...flags].map(flagChip);
}

function editControl(key, row, card) {
  if (key === 'ramo') {
    const select = h('select', { name: key }, ...Object.entries(BRANCHES).map(([value, label]) => h('option', { value }, label)));
    select.value = card.ramo.value;
    select.setAttribute('aria-label', 'Ramo');
    return select;
  }
  const input = h('input', { type: 'text', name: key, value: card[key].value, maxLength: CARD_VALUE_MAX, autocomplete: 'off', placeholder: row.placeholder ?? '' });
  input.setAttribute('aria-label', key === 'plataforma' ? 'Plataforma' : row.label);
  return input;
}

/**
 * @param {HTMLElement} root
 * @param {{getBusiness: () => object, script: object, settings: object, warning?: string|null,
 *          session: object, getPain: () => string, onCardChange: (callCard: object) => Promise<void>}} options
 */
export function mountCallTab(root, { getBusiness, script, settings, warning, session, getPain, onCardChange }) {
  const state = { stepIndex: 0, objection: null, editing: null };
  const cardRows = h('dl', { className: 'cola-rows' });
  const cardStatus = h('p', { className: 'status', role: 'status', 'aria-live': 'polite' });
  const scriptBox = h('div', { className: 'script-box' });
  root.replaceChildren(
    h(
      'div',
      { className: 'call-tab' },
      h('section', { className: 'card cola', 'aria-labelledby': 'cola-title' }, h('h2', { id: 'cola-title' }, 'Cartão de cola'), cardRows, cardStatus),
      scriptBox,
    ),
  );

  const currentCard = () => buildCard(getBusiness(), getBusiness()?.callCard ?? {}, new Date());
  const setCardStatus = (message, isError = false) => {
    cardStatus.textContent = message;
    cardStatus.classList.toggle('error', isError);
  };

  async function saveCard(overrides) {
    state.editing = null;
    setCardStatus('A guardar…');
    renderCard();
    try {
      await onCardChange(overrides);
      setCardStatus('Guardado nesta ficha.');
    } catch (error) {
      setCardStatus(`Não consegui guardar: ${error.message}`, true);
    }
  }

  function editRow(row, card) {
    const controls = row.keys.map((key) => editControl(key, row, card));
    const form = h(
      'form',
      { className: 'cola-edit' },
      ...controls,
      h('button', { type: 'submit', className: 'small' }, 'Guardar'),
      h('button', { type: 'button', className: 'secondary small', onclick: () => { state.editing = null; renderCard(); } }, 'Cancelar'),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const typed = Object.fromEntries(controls.map((control) => [control.name, control.value.trim()]));
      saveCard({ ...(getBusiness()?.callCard ?? {}), ...typed });
    });
    form.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      state.editing = null;
      renderCard();
    });
    return form;
  }

  function showRow(row, card) {
    const edited = row.keys.some((key) => card[key].edited);
    const reset = () => {
      const overrides = { ...(getBusiness()?.callCard ?? {}) };
      row.keys.forEach((key) => delete overrides[key]);
      saveCard(overrides);
    };
    return h(
      'div',
      { className: 'cola-show' },
      h('span', { className: 'cola-text' }, rowValue(row, card), ...rowFlags(row, card)),
      h(
        'span',
        { className: 'cola-actions' },
        h('button', { type: 'button', className: 'secondary small', 'aria-label': `Editar ${row.label}`, onclick: () => { state.editing = row.id; renderCard(); } }, 'Editar'),
        edited ? h('button', { type: 'button', className: 'secondary small', 'aria-label': `Repor ${row.label}`, onclick: reset }, 'Repor') : null,
      ),
    );
  }

  function renderCard() {
    const card = currentCard();
    cardRows.replaceChildren(
      ...CARD_ROWS.flatMap((row) => [
        h('dt', { className: 'cola-label' }, row.label),
        h('dd', {}, state.editing === row.id ? editRow(row, card) : showRow(row, card)),
      ]),
    );
    cardRows.querySelector('.cola-edit input, .cola-edit select')?.focus();
  }

  function stepper() {
    return h(
      'ol',
      { className: 'stepper', 'aria-label': 'Passos do script' },
      ...script.steps.map((step, index) =>
        h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              'data-focus-key': `step-${index}`,
              ...(index === state.stepIndex && { 'aria-current': 'step' }),
              onclick: () => goTo(index),
            },
            `${index + 1} ${step.title}`,
          ),
        ),
      ),
    );
  }

  function branchToggle(branch) {
    return h(
      'div',
      { className: 'branch-toggle', role: 'group', 'aria-label': 'Ramo desta chamada' },
      ...Object.entries(BRANCHES).map(([value, label]) =>
        h('button', { type: 'button', 'data-focus-key': `branch-${value}`, 'aria-pressed': String(branch === value), onclick: () => session.setBranch(value) }, label),
      ),
    );
  }

  function objectionPanel(flags, values) {
    const objection = script.objections.find((o) => o.id === state.objection);
    if (!objection) return null;
    return h(
      'div',
      { className: 'objection-panel', role: 'region', 'aria-label': `Resposta à objeção ${objection.label}` },
      h(
        'div',
        { className: 'objection-head' },
        h('h3', {}, objection.label),
        h('button', { type: 'button', className: 'secondary small', 'data-focus-key': 'close-objection', onclick: closeObjection }, 'Fechar'),
      ),
      ...objectionBlocks(objection, flags).map((block) => renderBlock(block, values)),
      h('p', { className: 'objection-rule' }, script.objectionRule),
    );
  }

  function objectionsBar() {
    return h(
      'section',
      { className: 'objections-bar', 'aria-label': 'Objeções' },
      h('span', { className: 'mini-title' }, 'Objeções'),
      ...script.objections.map((objection) =>
        h(
          'button',
          {
            type: 'button',
            className: `objection-btn${state.objection === objection.id ? ' active' : ''}`,
            'data-focus-key': `objection-${objection.id}`,
            onclick: () => openObjection(objection.id),
          },
          objection.label,
        ),
      ),
    );
  }

  function stepNav() {
    const last = script.steps.length - 1;
    return h(
      'div',
      { className: 'step-nav' },
      h('button', { type: 'button', className: 'secondary', 'data-focus-key': 'prev', disabled: state.stepIndex === 0, onclick: () => goTo(state.stepIndex - 1) }, '← Anterior'),
      h('button', { type: 'button', 'data-focus-key': 'next', disabled: state.stepIndex === last, onclick: () => goTo(state.stepIndex + 1) }, 'Próximo →'),
    );
  }

  /** Re-renders the script and keeps the keyboard focus on the same control. */
  function renderScript(focusKey = null) {
    const active = root.contains(document.activeElement) ? document.activeElement.getAttribute('data-focus-key') : null;
    const business = getBusiness();
    const card = currentCard();
    const closing = closingSlots(business?.maps?.openingHours, new Date());
    const values = templateValues({ card, pain: getPain(), closing });
    const flags = scriptFlags(settings, closing);
    const step = script.steps[state.stepIndex];
    const branch = session.state.branch ?? card.ramo.value;

    scriptBox.replaceChildren(
      h(
        'section',
        { className: 'card script', 'aria-label': 'Script da chamada' },
        h(
          'p',
          { className: 'settings-line' },
          `Script ${script.version} · Lembretes: ${yesNo(settings.lembretes)} · Domínio incluído: ${yesNo(settings.dominioIncluido)} · `,
          h('a', { href: '/script.html' }, 'Editar script'),
        ),
        warning ? h('p', { className: 'banner' }, warning) : null,
        stepper(),
        h(
          'div',
          { className: 'step-area' },
          h('h2', { className: 'step-title' }, `${state.stepIndex + 1} · ${step.title}`),
          BRANCH_STEPS.has(step.id) ? branchToggle(branch) : null,
          h('div', { className: 'step-body' }, ...stepBlocks(step, { branch, flags }).map((block) => renderBlock(block, values))),
          state.objection ? objectionPanel(flags, values) : null,
        ),
        stepNav(),
      ),
      objectionsBar(),
    );
    const key = focusKey ?? active;
    if (key) scriptBox.querySelector(`[data-focus-key="${key}"]`)?.focus();
  }

  function goTo(index) {
    state.stepIndex = Math.max(0, Math.min(script.steps.length - 1, index));
    state.objection = null;
    renderScript();
  }

  function openObjection(id) {
    state.objection = id;
    session.addObjection(id);
    renderScript('close-objection');
  }

  function closeObjection() {
    const id = state.objection;
    state.objection = null;
    renderScript(id ? `objection-${id}` : null);
  }

  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.objection) closeObjection();
  });

  session.prime(currentCard().ramo.value);
  renderCard();
  renderScript();

  return {
    /** New data for the business (polling or a saved edit). */
    update() {
      session.prime(currentCard().ramo.value);
      if (!state.editing) renderCard();
      renderScript();
    },
    /** The pain field changed: refresh the [dor] in the script. */
    setPain() {
      renderScript();
    },
    /** The call session changed (e.g. the branch). */
    refresh() {
      renderScript();
    },
    /** "Nova chamada": back to the first step. */
    resetCall() {
      state.stepIndex = 0;
      state.objection = null;
      session.prime(currentCard().ramo.value);
      renderScript();
    },
  };
}
