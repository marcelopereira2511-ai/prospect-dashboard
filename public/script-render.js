// Draws script lines on the page. Shared by the call tab and the script editor preview,
// so what you see while editing is exactly what you see during the call.
import { h } from './dom.js';
import { fillTemplate } from './call-script.js';

/** A line with its [fields] filled in; missing fields show their name, highlighted. Never HTML. */
export function lineContent(text, values) {
  return fillTemplate(text, values).map((segment) => {
    if (segment.text !== undefined) return segment.text;
    if (segment.missing) return h('mark', { className: 'field-missing', title: 'Campo em falta' }, segment.field);
    return h('span', { className: 'field-value' }, segment.value);
  });
}

export function renderBlock(block, values) {
  switch (block.type) {
    case 'say':
      return h('p', { className: 'say' }, ...lineContent(block.text, values));
    case 'cue':
      return h('p', { className: 'cue' }, block.text);
    case 'note':
      return h('p', { className: 'screen-note' }, ...lineContent(block.text, values));
    case 'if':
      return h('div', { className: 'if-block' }, h('span', { className: 'if-label' }, `${block.label}:`), h('p', { className: 'say small' }, ...lineContent(block.text, values)));
    case 'list':
      return h('ol', { className: 'say-list' }, ...(block.items ?? []).map((item) => h('li', {}, ...lineContent(item, values))));
    default:
      return null;
  }
}
