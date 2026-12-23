#!/usr/bin/env node
// Optional, for your own Supabase project only: which tables can anyone read with the public key?
//
//   node rls-check.mjs <url> --i-own-this-project [--table <name>]... [--out <run-dir>]
//
// Missing Row Level Security is the classic way an AI-built app leaks its whole database, and the
// anon key in the page is all a stranger needs. The check asks for row counts only (HEAD requests):
// it reads no rows, writes nothing, and never prints the key. A readable table is a question, not a
// verdict: public content is meant to be readable.

import { newPage, visit } from './lib/browser.mjs';
import { emit, parseArgs, requireUrl, usageError } from './lib/cli.mjs';
import { guardNetwork, pool, redactUrl, request } from './lib/http.mjs';
import { launchChromium, runMain } from './lib/runtime.mjs';
import { findSupabase, rowCount } from './lib/supabase-rules.mjs';

runMain(async () => {
  const opts = parseArgs(process.argv.slice(2), { values: ['--out'], multi: ['--table'], flags: ['--i-own-this-project'] });
  const url = requireUrl(opts._[0], 'usage: node rls-check.mjs <url> --i-own-this-project [--table <name>]... [--out <run-dir>]');
  if (!opts['i-own-this-project']) usageError('This check queries the database behind the site. Run it only for a project the user owns, after they agreed, with --i-own-this-project.');

  await guardNetwork(url);
  const browser = await launchChromium();
  const texts = [];
  try {
    const { page } = await newPage(browser);
    const bodies = [];
    page.on('request', (r) => texts.push(r.url()));
    page.on('response', (r) => { if (r.request().resourceType() === 'script') bodies.push(r.text().catch(() => '')); });
    const { blocked } = await visit(page, url);
    if (blocked) usageError(`not measured: ${blocked}`);
    await page.waitForTimeout(1500);
    texts.push(await page.content(), ...(await Promise.all(bodies)));
  } finally {
    await browser.close();
  }

  const { project, key, tables } = findSupabase(texts.join('\n'), opts.table);
  if (!project || !key) {
    emit({ part: 'rls', scored: false, supabase: false, note: 'no Supabase project URL with a public key found on this page' }, opts.out, 'rls');
    return;
  }
  const results = await pool(tables.slice(0, 50), 4, async (table) => {
    const res = await request(`${project}/rest/v1/${encodeURIComponent(table)}?select=*&limit=1`, { method: 'HEAD', headers: { apikey: key, ...(key.startsWith('eyJ') && { authorization: `Bearer ${key}` }), prefer: 'count=exact' } });
    const rows = [200, 206].includes(res.status) ? rowCount(res.headers.get('content-range')) : null;
    return { table, readable: res.error || res.status >= 500 ? null : rows !== null && rows > 0, rows, status: res.status ?? res.error };
  });
  emit({
    part: 'rls', scored: false, supabase: true, project: redactUrl(project), checked: results.length,
    readable_by_anyone: results.filter((r) => r.readable).map(({ table, rows }) => ({ table, rows })),
    empty_or_protected: results.filter((r) => r.readable === false).map((r) => r.table),
    not_measured: results.filter((r) => r.readable === null).map((r) => r.table),
    note: 'Row Level Security returns zero rows instead of an error, so an empty table and a protected one look the same. Only tables named in the loaded scripts were checked; add others with --table.',
  }, opts.out, 'rls');
});
