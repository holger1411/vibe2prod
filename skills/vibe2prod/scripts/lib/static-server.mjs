// Serves a build directory the way a static host does: real 404s, 404.html when present, gzip,
// clean URLs, no dotfiles. Bound to 127.0.0.1 only.
import { createServer } from 'node:http';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf', '.map': 'application/json', '.md': 'text/markdown; charset=utf-8',
};
const isFile = (p) => existsSync(p) && statSync(p).isFile();

export function resolveFile(root, pathname) {
  let path;
  try { path = decodeURIComponent(pathname); } catch { return null; }
  if (path.includes('\0') || path.split(/[\\/]/).some((s) => s.startsWith('.') && s !== '.well-known')) return null;
  const base = join(root, path);
  const hit = [base, join(base, 'index.html'), `${base.replace(/[\\/]$/, '')}.html`].find(isFile);
  if (!hit) return null;
  const real = realpathSync(hit);
  return real.startsWith(realpathSync(root) + sep) ? real : null;
}

// Sites built for a sub-path (GitHub Pages, `base`, `basePath`) reference /repo/app.js while the
// file sits at /app.js. Returns that prefix, or "/".
export function detectBase(root) {
  const index = resolveFile(root, '/index.html');
  if (!index) return '/';
  for (const [, ref] of readFileSync(index, 'utf8').matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)=["']?(\/[^/"'\s>][^"'\s>?#]*)/gi)) {
    if (!extname(ref) || resolveFile(root, ref)) continue;
    const parts = ref.split('/').slice(1);
    for (let i = 1; i < parts.length; i++) if (resolveFile(root, `/${parts.slice(i).join('/')}`)) return `/${parts.slice(0, i).join('/')}/`;
  }
  return '/';
}

export const normalizeBase = (base) => `/${base.split('/').filter(Boolean).join('/')}/`.replace('//', '/');

export async function serveDirectory(root, port = 0, base = '/') {
  const server = createServer((req, res) => {
    let pathname;
    try { pathname = new URL(req.url.replace(/^\/+/, '/'), 'http://localhost').pathname; } catch { res.writeHead(400); res.end(); return; }
    const hit = pathname.startsWith(base) ? resolveFile(root, `/${pathname.slice(base.length)}`) : null;
    const file = hit ?? resolveFile(root, '/404.html');
    const status = hit ? 200 : 404;
    const type = file ? TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' : 'text/plain; charset=utf-8';
    let body = file ? readFileSync(file) : Buffer.from('Not found');
    const headers = { 'content-type': type, 'cache-control': 'no-cache' };
    if (/text|json|xml|svg|javascript/.test(type) && /gzip/.test(req.headers['accept-encoding'] ?? '')) { body = gzipSync(body); headers['content-encoding'] = 'gzip'; }
    res.writeHead(status, { ...headers, 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}${base}`, close: () => { server.closeAllConnections(); server.close(); } };
}
