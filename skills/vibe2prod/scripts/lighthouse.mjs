#!/usr/bin/env node
// Cat 1 Performance plus the Lighthouse scores for Cat 2 and Cat 3. Decides P1–P4.
//
//   node lighthouse.mjs <url> [--out <run-dir>] [--mode remote|local] [--agents]
//
// Three performance runs, median per metric; accessibility and SEO ride along on the first run.
// Exit 3 = Lighthouse or its browser missing or blocked (→ INCONCLUSIVE).

import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emit, parseArgs, requireUrl } from './lib/cli.mjs';
import { getJson, guardNetwork, leavesPublicWeb, redactUrl, redirectsToPrivate } from './lib/http.mjs';
import { judgePerformance, median, scoreShares } from './lib/lighthouse-rules.mjs';
import { killTree } from './lib/processes.mjs';
import { classifyLaunchError, startChromium, lighthouseCli, loadPackage, runMain } from './lib/runtime.mjs';

const RUNS = 3;
const ATTEMPTS = 3;

function runOnce(cli, url, categories, file, env, sandboxed) {
  const chromeFlags = `--headless=new${sandboxed ? '' : ' --no-sandbox'}`;
  const args = [cli, url, '--output=json', `--output-path=${file}`, `--only-categories=${categories.join(',')}`, `--chrome-flags=${chromeFlags}`, '--quiet', '--no-enable-error-reporting', '--disable-full-page-screenshot'];
  return new Promise((resolve) => {
    const child = execFile(process.execPath, args, { env, maxBuffer: 16 * 1024 * 1024 }, (err, _out, stderr) => {
      clearTimeout(timer);
      if (!existsSync(file)) return resolve({ error: (stderr || err?.message || 'no output').trim().split('\n').at(-1) });
      try {
        const lhr = JSON.parse(readFileSync(file, 'utf8'));
        rmSync(file);
        const num = (id) => lhr.audits?.[id]?.numericValue;
        const values = { score: lhr.categories?.performance?.score, lcp: num('largest-contentful-paint'), cls: num('cumulative-layout-shift'), tbt: num('total-blocking-time') };
        if (Object.values(values).some((v) => typeof v !== 'number')) return resolve({ error: lhr.runtimeError?.message ?? 'incomplete Lighthouse result' });
        resolve({ values: { ...values, fcp: num('first-contentful-paint'), ttfb: num('server-response-time'), si: num('speed-index') }, lhr });
      } catch (e) { resolve({ error: e.message }); }
    });
    // Lighthouse does not stop its Chrome when it is killed itself.
    const timer = setTimeout(() => killTree(child.pid), 120000);
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2), { values: ['--out', '--mode'], flags: ['--agents'] });
  const url = requireUrl(opts._[0], 'usage: node lighthouse.mjs <url> [--out <run-dir>] [--mode remote|local] [--agents]');
  await guardNetwork(url);
  if (await redirectsToPrivate(url)) throw new Error('not measured: the page redirects to a private network address');
  const cli = lighthouseCli();
  // Fail early and with the right hint when the browser cannot start here.
  const { browser, sandboxed } = await startChromium();
  await browser.close();
  const env = { ...process.env, CHROME_PATH: process.env.CHROME_PATH || loadPackage('playwright').chromium.executablePath() };
  const dir = mkdtempSync(join(tmpdir(), 'vibe2prod-lh-'));
  process.on('SIGTERM', () => { rmSync(dir, { recursive: true, force: true }); process.exit(143); });

  const runs = [];
  const errors = [];
  let first = null;
  try {
    for (let i = 0; i < RUNS; i++) {
      const categories = i === 0 ? ['performance', 'accessibility', 'seo', ...(opts.agents ? ['agentic-browsing'] : [])] : ['performance'];
      let result;
      for (let a = 0; a < ATTEMPTS; a++) {
        result = await runOnce(cli, url, categories, join(dir, `run-${i}-${a}.json`), env, sandboxed);
        if (!result.error) break;
        errors.push(`run ${i + 1}, attempt ${a + 1}: ${result.error.replace(/https?:\/\/\S+/g, redactUrl)}`);
        if (classifyLaunchError(result.error) === 'missing') break;
      }
      // A script can still move the page elsewhere. Nothing from there may reach the report.
      if (result.lhr && await leavesPublicWeb(result.lhr.finalDisplayedUrl ?? url)) throw new Error('not measured: the page redirects to a private network address');
      if (result.error) break; // fewer than three good runs is no median
      runs.push(result.values);
      if (i === 0) first = result.lhr;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const complete = runs.length === RUNS;
  const medians = complete ? Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((r) => r[k] ?? 0))])) : null;
  const { gates, evidence } = judgePerformance(medians);
  const category = (id) => {
    const c = first?.categories?.[id];
    return typeof c?.score === 'number' ? { lighthouse: c.score, audits: scoreShares(c, first.audits) } : { lighthouse: null };
  };

  const opportunities = (first?.categories?.performance?.auditRefs ?? [])
    .map((r) => first.audits[r.id])
    .filter((a) => typeof a?.score === 'number' && a.score < 0.9 && !['largest-contentful-paint', 'cumulative-layout-shift', 'total-blocking-time', 'first-contentful-paint', 'speed-index'].includes(a.id))
    .map((a) => ({ id: a.id, title: a.title, value: a.displayValue ?? null, items: (a.details?.items ?? []).slice(0, 3).map((i) => i.url ?? i.node?.snippet ?? i.label).filter((x) => typeof x === 'string').map((x) => x.slice(0, 200)) }));
  if (opportunities.length && complete) evidence['performance/opportunities'] = opportunities;

  // Field data (including INP, which a lab run cannot measure) when a key is configured.
  let field = null;
  if (process.env.PAGESPEED_API_KEY && opts.mode !== 'local') {
    const api = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    api.search = new URLSearchParams({ url, key: process.env.PAGESPEED_API_KEY, category: 'performance', strategy: 'mobile' });
    const res = await getJson(api.href, { timeout: 90000 });
    field = Object.fromEntries(Object.entries(res.json?.loadingExperience?.metrics ?? {}).map(([k, v]) => [k, { p75: v.percentile, rating: v.category }]));
  }

  emit({
    part: 'lighthouse', url: redactUrl(url), gates, evidence, errors,
    categories: { performance: { lighthouse: medians?.score ?? null }, accessibility: category('accessibility'), seo: category('seo') },
    lighthouse_version: first?.lighthouseVersion ?? null, medians, runs, field_data: field,
    ...(opts.agents && { agentic_browsing: (first?.categories?.['agentic-browsing']?.auditRefs ?? []).map((r) => ({ id: r.id, score: first.audits[r.id].score, mode: first.audits[r.id].scoreDisplayMode })) }),
  }, opts.out, 'lighthouse');
}

runMain(main);
