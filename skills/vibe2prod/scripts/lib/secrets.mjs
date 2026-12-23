// Secret detection for veto V5 (SKILL.md → Cat 8.5). Pure functions, no I/O.
// Matches are reported by pattern name, source and offset — never by value.

// Every pattern here is a secret: none is legitimately client-side. The leading guard keeps a
// pattern from matching inside a longer identifier (task_test_mode is not a Stripe key), and the
// length floors sit below every real key of the type but above the usual documentation stand-ins.
const key = (body) => new RegExp(`(?<![A-Za-z0-9_-])${body}`, 'g');
export const SECRET_PATTERNS = [
  ['stripe-secret', key('sk_live_[A-Za-z0-9]{16,}')],
  ['stripe-test-secret', key('sk_test_[A-Za-z0-9]{16,}')],
  ['stripe-restricted', key('rk_live_[A-Za-z0-9]{16,}')],
  ['openai', key('sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}')],
  ['openai-legacy', key('sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}')],
  ['anthropic', key('sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{20,}')],
  ['openrouter', key('sk-or-v1-[a-f0-9]{64}')],
  ['groq', key('gsk_[A-Za-z0-9]{20,}')],
  ['xai', key('xai-[A-Za-z0-9]{40,}')],
  ['perplexity', key('pplx-[A-Za-z0-9]{40,}')],
  ['huggingface', key('hf_[A-Za-z0-9]{30,}')],
  ['replicate', key('r8_[A-Za-z0-9]{20,}')],
  ['supabase-secret', key('sb_secret_[A-Za-z0-9_-]{20,}')],
  ['github-token', key('gh[pousr]_[A-Za-z0-9]{36}')],
  ['github-fine-grained', key('github_pat_[A-Za-z0-9_]{60,}')],
  ['slack', key('xox[baprs]-(?=[A-Za-z0-9-]*\\d{6})[A-Za-z0-9-]{20,}')],
  ['sendgrid', key('SG\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}')],
  // The header alone is a string constant in every crypto library; a key has a body.
  ['private-key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |)PRIVATE KEY-----(?:\\r|\\n|\s)*[A-Za-z0-9+/=]{40,}/g],
  ['aws-access-key', key('AKIA[0-9A-Z]{16}(?![0-9A-Za-z])')],
];

// Values that say themselves they are stand-ins go to `review`, never straight to V5.
const STAND_IN = /example|your[-_]?|placeholder|x{6,}|dummy|redacted|changeme|(?<![A-Za-z])fake/i;

export const JWT = /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
export const GOOGLE_KEY = /AIza[A-Za-z0-9_-]{35}/g;

export const AI_ENDPOINTS = /(?:generativelanguage|aiplatform)\.googleapis\.com/;

function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

// JWT rule: decode the payload instead of failing on the regex alone.
export function classifyJwt(token, now = Date.now()) {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload !== 'object') return { verdict: 'review', reason: 'looks like a JWT but does not decode' };
  const role = payload.role;
  const iss = typeof payload.iss === 'string' ? payload.iss : undefined;
  if (role === 'anon') {
    return !iss || /supabase/i.test(iss)
      ? { verdict: 'public', role, iss, reason: 'Supabase anon key — public by design' }
      : { verdict: 'review', role, iss, reason: 'role "anon" from an issuer other than Supabase' };
  }
  if (role === 'service_role') return { verdict: 'secret', role, iss, reason: 'service_role bypasses Row Level Security' };
  const expired = typeof payload.exp === 'number' && payload.exp * 1000 < now - 30 * 24 * 3600 * 1000;
  const credentialClaims = ['role', 'scope', 'sub'].some((k) => k in payload);
  if (expired && !credentialClaims) return { verdict: 'review', iss, reason: 'long-expired token without credential claims' };
  return { verdict: 'secret', role, iss, reason: 'JWT in client code' };
}

// Scans one text source. `source` is a URL or file path used only for reporting.
export function scanText(text, source) {
  const secrets = [];
  const informational = [];
  const review = [];
  const googleKeys = [];

  for (const [name, re] of SECRET_PATTERNS) {
    for (const m of text.matchAll(re)) (STAND_IN.test(m[0]) ? review : secrets).push({ pattern: name, source, offset: m.index });
  }
  for (const m of text.matchAll(JWT)) {
    const c = classifyJwt(m[0]);
    const entry = { pattern: 'jwt', source, offset: m.index, role: c.role, iss: c.iss, reason: c.reason };
    if (c.verdict === 'secret') secrets.push(entry);
    else if (c.verdict === 'public') informational.push(entry);
    else review.push(entry);
  }
  for (const m of text.matchAll(GOOGLE_KEY)) {
    // The key itself is kept only in memory so the caller can match it against network
    // requests; it is stripped before anything is printed.
    googleKeys.push({ pattern: 'google-api-key', source, offset: m.index, _value: m[0] });
  }
  return { secrets, informational, review, googleKeys };
}

// An exposed-file probe only counts when the body matches the file's format —
// SPA fallbacks answer every path with index.html and a 200.
export function looksLikeExposedFile(path, body) {
  if (typeof body !== 'string') return false;
  if (/\/\.env[^/]*$/.test(path)) return /^[A-Z_][A-Z0-9_]*=/m.test(body);
  if (path.endsWith('/.git/config')) return body.includes('[core]');
  if (path.endsWith('/.git/HEAD')) return body.startsWith('ref: refs/');
  return false;
}

export const EXPOSED_FILE_PATHS = ['/.env', '/.env.local', '/.env.production', '/.git/config', '/.git/HEAD'];

// .env.example and friends are meant to be shared.
export const isEnvFile = (name) => /^\.env(\.|$)/.test(name) && !/\.(example|sample|template|dist)$/.test(name);

// Client-exposing prefixes whose name says "secret" (Local Project Mode).
const PUBLIC_SECRET_NAME = /\b(?:NEXT_PUBLIC_|VITE_|PUBLIC_|NUXT_PUBLIC_|EXPO_PUBLIC_|REACT_APP_)\w*(?:SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|_SK\b|API_KEY)\w*/g;
// Keys these services document as public.
const PUBLIC_BY_DESIGN = /FIREBASE|MAPS|MAPBOX|POSTHOG|ALGOLIA_(?:SEARCH|PUBLIC)|RECAPTCHA_SITE|SEGMENT_WRITE|AMPLITUDE|MIXPANEL/;

export function findPublicSecretNames(text, source) {
  const out = [];
  for (const m of text.matchAll(PUBLIC_SECRET_NAME)) {
    if (/API_KEY/.test(m[0]) && !/SECRET|PRIVATE|SERVICE_ROLE|PASSWORD/.test(m[0]) && PUBLIC_BY_DESIGN.test(m[0])) continue;
    out.push({ name: m[0], source, offset: m.index });
  }
  return out;
}

// The audited page controls source-map URLs, so only fetch http(s) maps from the script's
// own origin or the audited page's origin — never an arbitrary (internal) host it points at.
export function resolveSourceMap(ref, scriptUrl, pageUrl) {
  try {
    const map = new URL(ref, scriptUrl);
    if (map.protocol !== 'http:' && map.protocol !== 'https:') return null;
    const allowed = [new URL(scriptUrl).origin, new URL(pageUrl).origin];
    return allowed.includes(map.origin) ? map.href : null;
  } catch {
    return null;
  }
}

const SOURCE_MAP = /[#@]\s*sourceMappingURL=([^\s'"*]+)\s*(?:\*\/)?\s*$/m;

export function sourceMapUrl(scriptBody, scriptUrl) {
  const m = scriptBody.match(SOURCE_MAP);
  if (!m || m[1].startsWith('data:')) return null;
  try {
    return new URL(m[1], scriptUrl).href;
  } catch {
    return null;
  }
}

export const sourcesOf = (map) => (Array.isArray(map?.sourcesContent) ? map.sourcesContent.filter(Boolean).join('\n') : '');

// A source map embedded as a data: URL is part of the script itself.
export function inlineSourceMap(scriptBody) {
  const m = scriptBody.match(SOURCE_MAP);
  const data = m?.[1].match(/^data:application\/json[^,]*;base64,(.+)$/);
  if (!data) return '';
  try { return sourcesOf(JSON.parse(Buffer.from(data[1], 'base64').toString('utf8'))); } catch { return ''; }
}

// Same-origin scripts a bundle mentions but the first page load never requested: lazy routes such
// as an admin area are where keys hide.
export function chunkRefs(scriptBody, scriptUrl, pageUrl) {
  const origin = new URL(pageUrl).origin;
  if (new URL(scriptUrl).origin !== origin) return [];
  const out = new Set();
  for (const m of scriptBody.matchAll(/["'`]((?:\.{0,2}\/)?[\w@~.-]+(?:\/[\w@~.-]+)*\.m?js)["'`]/g)) {
    const ref = m[1];
    const bases = ref.startsWith('/') ? [origin] : ref.startsWith('.') ? [scriptUrl] : [`${origin}/`, scriptUrl];
    for (const base of bases) {
      const u = new URL(ref, base);
      if (u.origin === origin) out.add(u.href);
    }
  }
  return [...out];
}
