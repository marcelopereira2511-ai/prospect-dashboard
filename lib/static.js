import path from 'node:path';

const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
});

/**
 * Maps a request path to a file inside `root`, or null if it would escape it.
 * @param {string} root
 * @param {string} urlPath
 * @returns {string | null}
 */
export function resolveStaticPath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = decoded === '/' ? '/index.html' : decoded;
  const absRoot = path.resolve(root);
  const target = path.resolve(absRoot, `.${relative}`);
  if (target !== absRoot && !target.startsWith(absRoot + path.sep)) return null;
  return target;
}

/**
 * @param {string} file
 * @returns {string | null} null for file types the app does not serve
 */
export function contentTypeFor(file) {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? null;
}
