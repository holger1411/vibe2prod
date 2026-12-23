#!/usr/bin/env node
// Optional look beyond the front page. Never part of 2Prod or the Readiness Score: the number of
// routes differs per site, and both headline numbers have to stay comparable.
//
//   node routes.mjs <url> [--limit 10] [--out <run-dir>]
//
// Opens internal pages (from the front page's links, then the sitemap) and only looks: no clicks,
// no form input.

import { newPage, visit as open } from './lib/browser.mjs';
import { emit, parseArgs, requireUrl } from './lib/cli.mjs';
import { guardNetwork, redactUrl, request } from './lib/http.mjs';
import { isRobots, matchPlaceholderText, sitemapCandidates } from './lib/page-rules.mjs';
import { pickRoutes, routeProblems } from './lib/route-rules.mjs';
import { launchChromium, runMain } from './lib/runtime.mjs';

runMain(async () => {
  const opts = parseArgs(process.argv.slice(2), { values: ['--limit', '--out'] });
  const url = requireUrl(opts._[0], 'usage: node routes.mjs <url> [--limit 10] [--out <run-dir>]');
  const limit = Math.min(30, Math.max(1, Number(opts.limit) || 10));
  const { origin } = new URL(url);

  await guardNetwork(url);
  const browser = await launchChromium();
  const routes = [];
  try {
    const { context, page: unused } = await newPage(browser, { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
    await unused.close();
    const visit = async (target) => {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e.message ?? e).slice(0, 200)));
      try {
        const { status, blocked } = await open(page, target);
        if (blocked) return { url: target, error: blocked, links: [], errors };
        await page.waitForFunction(() => globalThis.__v2p.visibleText().length > 50, null, { timeout: 3000 }).catch(() => {});
        const facts = await page.evaluate(() => ({
          title: document.title.trim(), text: globalThis.__v2p.visibleText(), links: globalThis.__v2p.deepAll('a[href]').map((a) => a.href),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        }));
        return { url: target, status, errors, left: new URL(page.url()).origin !== origin, ...facts };
      } catch (err) {
        return { url: target, error: err.message.split('\n')[0], links: [], errors };
      } finally {
        await page.close();
      }
    };

    const front = await visit(url);
    let extra = [];
    const robots = await request(`${origin}/robots.txt`);
    for (const c of sitemapCandidates(isRobots(robots) ? robots.body : '', url, 'local')) {
      const res = await request(c);
      const locs = [...res.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
      if (res.status === 200 && locs.length) { extra = locs.filter((l) => !/\.xml(\.gz)?$/.test(l)); break; }
    }
    for (const target of pickRoutes(url, front.links, extra, limit)) {
      const route = await visit(target);
      if (!route.left) routes.push(route); // redirected to another site
    }

    const seen = [front, ...routes];
    emit({
      part: 'routes', scored: false, checked: routes.length,
      routes: routes.map((r) => ({ url: redactUrl(r.url), title: r.title ?? null, problems: routeProblems(r, seen, matchPlaceholderText) })),
    }, opts.out, 'routes');
  } finally {
    await browser.close();
  }
});
