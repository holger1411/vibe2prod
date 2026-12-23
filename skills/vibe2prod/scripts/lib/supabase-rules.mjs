// Pure helpers for rls-check.mjs.
import { classifyJwt } from './secrets.mjs';

export function findSupabase(text, extraTables = []) {
  const project = text.match(/https:\/\/[a-z0-9]{15,30}\.supabase\.co\b/)?.[0] ?? null;
  const publishable = text.match(/sb_publishable_[A-Za-z0-9_-]{20,}/)?.[0];
  const anon = [...text.matchAll(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)].map((m) => m[0]).find((t) => classifyJwt(t).verdict === 'public');
  const tables = new Set(extraTables);
  for (const m of text.matchAll(/\.from\(\s*["'`]([A-Za-z_][\w]*)["'`]\s*\)/g)) tables.add(m[1]);
  for (const m of text.matchAll(/\/rest\/v1\/([A-Za-z_]\w*)/g)) if (m[1] !== 'rpc') tables.add(m[1]);
  return { project, key: publishable ?? anon ?? null, tables: [...tables] };
}

// "0-0/42" → 42, "*/0" → 0
export function rowCount(range) {
  const m = range?.match(/\/(\d+)$/);
  return m ? Number(m[1]) : null;
}
