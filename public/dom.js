// DOM and network helpers shared by the pages.

const NODE_PROPS_AS_ATTRIBUTES = (key) => key === 'role' || key.startsWith('aria-') || key.startsWith('data-');

/**
 * Creates an element. Text always goes through textContent, so transcripts and scraped
 * text can never inject HTML. Null, undefined and false children are skipped.
 */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { className, ...rest } = props;
  if (className) node.className = className;
  for (const [key, value] of Object.entries(rest)) {
    if (NODE_PROPS_AS_ATTRIBUTES(key)) node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

/** Returns the URL only when it is http(s). Scraped links must never become `javascript:` hrefs. */
export function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** An external link, or plain text when the URL is not safe. */
export function externalLink(url, label) {
  const href = safeUrl(url);
  return href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label ?? href) : h('span', {}, label ?? String(url));
}

/** JSON request that throws an Error with the server's message. */
export async function api(method, url, body) {
  const hasBody = body !== undefined;
  const response = await fetch(url, {
    method,
    headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error ?? `Erro ${response.status}`), { status: response.status, errors: data.errors ?? [] });
  }
  return data;
}

const FILE_NAME = /filename="([^"]+)"/;

/**
 * Downloads a file from our server. Errors come back as an Error with the server's message
 * instead of opening an error page.
 * @returns {Promise<string>} the file name
 */
export async function downloadFile(url) {
  const response = await fetch(url);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error ?? `Erro ${response.status}`);
  }
  const fileName = response.headers.get('Content-Disposition')?.match(FILE_NAME)?.[1] ?? 'export.csv';
  const link = h('a', { href: URL.createObjectURL(await response.blob()), download: fileName });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
  return fileName;
}

/** "Are you sure?" in a modal dialog. Cancel is focused, and Escape also cancels. */
export function confirmDialog({ title, message, confirmLabel = 'Confirmar' }) {
  return new Promise((resolve) => {
    const dialog = h(
      'dialog',
      {},
      h(
        'form',
        { method: 'dialog' },
        h('h2', {}, title),
        h('p', {}, message),
        h(
          'div',
          { className: 'dialog-actions' },
          h('button', { type: 'submit', value: 'cancel', className: 'secondary', autofocus: true }, 'Cancelar'),
          h('button', { type: 'submit', value: 'confirm', className: 'danger' }, confirmLabel),
        ),
      ),
    );
    dialog.addEventListener(
      'close',
      () => {
        resolve(dialog.returnValue === 'confirm');
        dialog.remove();
      },
      { once: true },
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}
