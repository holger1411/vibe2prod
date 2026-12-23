// Everything a script prints or saves passes through sanitize(): reports end up in chats, files and
// hand-off briefs, and page content (console messages, URLs, snippets) can carry keys and tokens.
import { GOOGLE_KEY, JWT, SECRET_PATTERNS } from './secrets.mjs';

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;

export function redactText(text) {
  let out = text.replace(PRIVATE_KEY, '[private-key]').replace(/\/\/[^/\s:@"']+:[^/\s@"']+@/g, '//').replace(/([?&#][^=&\s"'`<>]+=)[^&\s"'`<>]+/g, '$1…');
  for (const [name, re] of [...SECRET_PATTERNS, ['token', JWT], ['google-api-key', GOOGLE_KEY]]) out = out.replace(re, `[${name}]`);
  return out;
}

export function sanitize(value) {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [redactText(k), sanitize(v)]));
  return value;
}
