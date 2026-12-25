// HTTP helpers. Nothing here throws: a failed request is a result with `error` set, so callers
// can tell "the site answered badly" from "the request never got an answer".
import { lookup } from 'node:dns/promises';
import { VERSION } from './version.mjs';

const UA = `Mozilla/5.0 (compatible; vibe2prod/${VERSION})`;
const MAX_BYTES = 100 * 1024 * 1024;

// While a public site is audited, no request may reach the user's own network: the site chooses its
// links, redirects, and file locations. Off when the audited host is private itself.
let publicOnly = false;

async function resolvesPrivate(hostname) {
  if (isPrivateHost(hostname)) return true;
  try {
    return (await lookup(hostname.replace(/^\[|\]$/g, ''), { all: true })).some((a) => isPrivateHost(a.address));
  } catch { return false; }
}

export async function guardNetwork(auditedUrl) {
  publicOnly = !(await resolvesPrivate(new URL(auditedUrl).hostname));
  return publicOnly;
}

// Tells a dead third-party host apart from a machine without internet access.
export const isOnline = () => lookup('registry.npmjs.org').then(() => true, () => false);

// Follows the redirects of the audited URL before a browser does.
export const redirectsToPrivate = async (url) => publicOnly && (await request(url)).error === 'PRIVATE_ADDRESS';

export const publicAuditOnly = () => publicOnly;

export const leavesPublicWeb = async (url) => publicOnly && /^https?:/.test(url) && resolvesPrivate(new URL(url).hostname);

export async function request(url, { method = 'GET', headers = {}, body, timeout = 15000, redirect = 'follow', maxBytes = MAX_BYTES } = {}) {
  const signal = AbortSignal.timeout(timeout);
  const failed = (error) => ({ status: null, url, headers: new Headers(), body: '', bytes: 0, error });
  let current = url;
  let options = { method, body, headers: { 'user-agent': UA, 'accept-encoding': 'gzip, br', ...headers } };
  try {
    for (let hop = 0; hop <= 10; hop++) {
      if (await leavesPublicWeb(current)) return failed('PRIVATE_ADDRESS');
      const res = await fetch(current, { ...options, redirect: 'manual', signal });
      const location = [301, 302, 303, 307, 308].includes(res.status) && redirect === 'follow' ? res.headers.get('location') : null;
      if (location) {
        await res.body?.cancel();
        const next = new URL(location, current);
        if (!/^https?:$/.test(next.protocol)) return failed('UNSUPPORTED_REDIRECT');
        // Credentials and bodies are meant for the first host only.
        if (next.origin !== new URL(current).origin) options = { method: options.method, headers: { 'user-agent': UA, 'accept-encoding': 'gzip, br' } };
        if (res.status === 303 || (res.status < 303 && options.method === 'POST')) options = { ...options, method: 'GET', body: undefined };
        current = next.href;
        continue;
      }
      if (options.method !== 'HEAD' && Number(res.headers.get('content-length') ?? 0) > maxBytes) { await res.body?.cancel(); return failed('TOO_LARGE'); }
      // Counted while reading: the announced length may be missing, wrong, or that of compressed data.
      const chunks = [];
      let size = 0;
      for await (const chunk of res.body ?? []) {
        size += chunk.length;
        if (size > maxBytes) return failed('TOO_LARGE');
        chunks.push(chunk);
      }
      const buf = Buffer.concat(chunks);
      return { status: res.status, url: current, headers: res.headers, body: buf.toString('utf8'), bytes: buf.length, error: null };
    }
    return failed('TOO_MANY_REDIRECTS');
  } catch (err) {
    return failed(err.cause?.code ?? err.name);
  }
}

export async function getJson(url, options) {
  const res = await request(url, options);
  if (res.error || res.status !== 200) return { ...res, json: null };
  try { return { ...res, json: JSON.parse(res.body) }; } catch { return { ...res, json: null, error: 'invalid JSON' }; }
}

// Runs fn over items with a fixed number of workers, keeping result order.
export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

export function isPrivateHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (/(^|\.)(localhost|local|internal|lan|home|corp|intranet|home\.arpa|fritz\.box)$/.test(h)) return true;
  if (!h.includes('.') && !h.includes(':')) return true; // single-label names only exist in local networks
  if (h === '::1' || h === '::' || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h) || h.startsWith('::ffff:')) return true;
  const m = h.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export function parseUrl(value, base) {
  try { return new URL(value, base); } catch { return null; }
}

// Query values can carry tokens. Reports keep the parameter names only.
export function redactUrl(value) {
  try {
    const u = new URL(value);
    u.username = ''; u.password = ''; u.hash = '';
    const names = [...u.searchParams.keys()];
    u.search = '';
    return names.length ? `${u.href}?${names.map((n) => `${encodeURIComponent(n)}=…`).join('&')}` : u.href;
  } catch {
    return String(value).split(/[?#]/)[0];
  }
}
