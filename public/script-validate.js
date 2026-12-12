// Shape rules for a call script. Pure: the server uses them to load and to save,
// and the script editor uses them to show problems while you type.
import {
  SCRIPT_STEP_IDS, BRANCH_STEP_IDS, OBJECTION_IDS, TEMPLATE_FIELDS, SCRIPT_FLAGS, templateFields,
} from './call-script.js';

export const LIMITS = Object.freeze({ lines: 20, text: 600, items: 12, title: 40, label: 60, rule: 300 });
export const LINE_TYPES = Object.freeze(['say', 'cue', 'note', 'if', 'list']);

const VERSION = /^v\d{1,3}$/;
const BRANCH_KEYS = ['sem', 'com'];
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const tooLong = (value, max) => typeof value === 'string' && value.length > max;

function textsOf(block) {
  return [block.text, block.label, ...(Array.isArray(block.items) ? block.items : [])].filter((t) => typeof t === 'string');
}

function contentErrors(block, where) {
  if (block.type === 'list') {
    if (!Array.isArray(block.items) || block.items.length === 0 || !block.items.every(isText)) return [`${where}: lista vazia ou inválida`];
    return block.items.length > LIMITS.items ? [`${where}: no máximo ${LIMITS.items} perguntas`] : [];
  }
  return isText(block.text) ? [] : [`${where}: falta o texto`];
}

function blockErrors(block, where) {
  if (!block || typeof block !== 'object' || !LINE_TYPES.includes(block.type)) return [`${where}: tipo de linha desconhecido`];
  const errors = contentErrors(block, where);
  if (block.type === 'if' && !isText(block.label)) errors.push(`${where}: falta a condição ("Se …")`);
  if (textsOf(block).some((text) => tooLong(text, LIMITS.text))) errors.push(`${where}: texto demasiado longo (máximo ${LIMITS.text} caracteres)`);
  if (tooLong(block.label, LIMITS.label)) errors.push(`${where}: condição demasiado longa (máximo ${LIMITS.label} caracteres)`);
  // No condition, or an empty one, means "always".
  if (block.when !== undefined && block.when !== null && block.when !== '') {
    const flag = typeof block.when === 'string' ? block.when.replace(/^!/, '') : '';
    if (!SCRIPT_FLAGS.includes(flag)) errors.push(`${where}: condição desconhecida "${block.when}"`);
  }
  for (const field of textsOf(block).flatMap(templateFields)) {
    if (!TEMPLATE_FIELDS.includes(field)) errors.push(`${where}: campo desconhecido [${field}]`);
  }
  return errors;
}

function listErrors(blocks, where) {
  if (!Array.isArray(blocks) || blocks.length === 0) return [`${where}: faltam as linhas`];
  if (blocks.length > LIMITS.lines) return [`${where}: no máximo ${LIMITS.lines} linhas`];
  return blocks.flatMap((block, i) => blockErrors(block, `${where}, linha ${i + 1}`));
}

function titleErrors(title, where, label) {
  if (!isText(title)) return [`${where}: falta ${label}`];
  return tooLong(title, LIMITS.title) ? [`${where}: ${label} demasiado longo (máximo ${LIMITS.title} caracteres)`] : [];
}

function stepErrors(step, expectedId, index) {
  if (step?.id !== expectedId) return [`passo ${index + 1}: devia ser "${expectedId}"`];
  const where = `passo ${index + 1} ("${expectedId}")`;
  const errors = titleErrors(step.title, where, 'o título');
  if (BRANCH_STEP_IDS.includes(expectedId)) {
    if (!step.branches) return [...errors, `${where}: faltam os ramos "sem" e "com"`];
    return [...errors, ...BRANCH_KEYS.flatMap((key) => listErrors(step.branches[key], `${where}, ramo "${key}"`))];
  }
  if (step.branches) errors.push(`${where}: este passo não tem ramos`);
  return [...errors, ...listErrors(step.blocks, where)];
}

function objectionErrors(objection, expectedId, index) {
  if (objection?.id !== expectedId) return [`objeção ${index + 1}: devia ser "${expectedId}"`];
  const where = `objeção "${expectedId}"`;
  return [...titleErrors(objection.label, where, 'o nome do botão'), ...listErrors(objection.blocks, where)];
}

/**
 * Checks the shape of a script. Returns the list of problems, empty when the script is valid.
 * @param {unknown} script
 * @returns {string[]}
 */
export function validateScript(script) {
  if (!script || typeof script !== 'object') return ['o ficheiro não é um objeto JSON'];
  const errors = [];
  if (!VERSION.test(script.version ?? '')) errors.push('versão inválida (use v1, v2…)');
  if (!isText(script.objectionRule)) errors.push('falta a regra das objeções');
  else if (tooLong(script.objectionRule, LIMITS.rule)) errors.push(`regra das objeções demasiado longa (máximo ${LIMITS.rule} caracteres)`);

  const steps = Array.isArray(script.steps) ? script.steps : [];
  if (steps.length !== SCRIPT_STEP_IDS.length) errors.push(`são precisos ${SCRIPT_STEP_IDS.length} passos`);
  SCRIPT_STEP_IDS.forEach((id, i) => errors.push(...(steps[i] ? stepErrors(steps[i], id, i) : [])));

  const objections = Array.isArray(script.objections) ? script.objections : [];
  if (objections.length !== OBJECTION_IDS.length) errors.push(`são precisas ${OBJECTION_IDS.length} objeções`);
  OBJECTION_IDS.forEach((id, i) => errors.push(...(objections[i] ? objectionErrors(objections[i], id, i) : [])));
  return errors;
}

function normalizeLine(block) {
  return {
    type: block.type,
    ...(block.type === 'if' && { label: block.label.trim() }),
    ...(block.type === 'list' ? { items: block.items.map((item) => item.trim()) } : { text: block.text.trim() }),
    ...(block.when && { when: block.when }),
  };
}

/**
 * A clean copy of a valid script: only the known properties, with the text trimmed.
 * Call it only after `validateScript` returned no errors.
 */
export function normalizeScript(script) {
  return {
    version: script.version,
    objectionRule: script.objectionRule.trim(),
    steps: script.steps.map((step) => ({
      id: step.id,
      title: step.title.trim(),
      ...(step.branches
        ? { branches: { sem: step.branches.sem.map(normalizeLine), com: step.branches.com.map(normalizeLine) } }
        : { blocks: step.blocks.map(normalizeLine) }),
    })),
    objections: script.objections.map((objection) => ({
      id: objection.id,
      label: objection.label.trim(),
      blocks: objection.blocks.map(normalizeLine),
    })),
  };
}
