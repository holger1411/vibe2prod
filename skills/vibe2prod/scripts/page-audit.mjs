#!/usr/bin/env node
// Measures everything about the page that is not Lighthouse, responsiveness, or secrets: vetos
// V1–V4, the A, S, H, Sec, R, As and AI gates, and the Cat 3–8 checks.
//
//   node page-audit.mjs <url> [--out <run-dir>] [--mode remote|local] [--w3c yes|no] [--agents]
//
// --w3c no keeps the HTML on this machine (default in local mode: unpublished pages are not sent to
// a third party without the user's consent). VIBE2PROD_NU_URL points H1 at a self-hosted validator.
// What only a reader can decide is returned under `review`. Exit 3 = browser missing or blocked.

import { emit, parseArgs, requireUrl } from './lib/cli.mjs';
import { newPage, visit } from './lib/browser.mjs';
import { settle } from './lib/dom-helpers.mjs';
import { guardNetwork, isOnline, isPrivateHost, parseUrl, pool, redactUrl, request } from './lib/http.mjs';
import { collectPage, parseRaw, prepareFocusWalk, probePaste, probeTextZoom } from './lib/page-collect.mjs';
import * as rules from './lib/page-rules.mjs';
import { zoomLocked } from './lib/responsive-rules.mjs';
import { launchChromium, loadPackage, runMain } from './lib/runtime.mjs';

const NU_PUBLIC = 'https://validator.w3.org/nu/?out=json';
const CRAWL_LIMIT = 2 * 1024 * 1024;

async function main() {
  const opts = parseArgs(process.argv.slice(2), { values: ['--out', '--mode', '--w3c'], flags: ['--agents'] });
  const url = requireUrl(opts._[0], 'usage: node page-audit.mjs <url> [--out <run-dir>] [--mode remote|local] [--w3c yes|no] [--agents]');
  const host = new URL(url).hostname;
  const publicSite = await guardNetwork(url);
  const mode = opts.mode ?? (publicSite ? 'remote' : 'local');
  const local = mode === 'local';

  const gates = {}; const vetos = {}; const checks = {}; const evidence = {}; const review = {}; const notes = [];
  const set = (target, id, state, detail) => { target[id] = state; if (state !== 'pass' && detail !== undefined) evidence[id] = detail; };
  const gate = (id, ok, detail) => set(gates, id, ok === null ? 'inconclusive' : ok ? 'pass' : 'fail', detail);
  const veto = (id, ok, detail) => set(vetos, id, ok === null ? 'inconclusive' : ok ? 'pass' : 'fail', detail);
  const check = (id, severity, detail) => { checks[id] = severity; if (severity && severity !== 'inconclusive' && detail !== undefined) evidence[id] = detail; };
  // One unexpected page must not cost every other result: what a group could not set stays inconclusive.
  const group = async (name, fn) => { try { await fn(); } catch (err) { notes.push(`${name}: not fully measured (${err.message.split('\n')[0]})`); } };
  const finish = (extra = {}) => emit({ part: 'page', url: redactUrl(url), mode, gates, vetos, checks, review, evidence, notes, ...extra }, opts.out, 'page');

  const browser = await launchChromium();
  try {
    const main = await request(url, { timeout: 30000 });
    if (!main.error && rules.isBotWall(main)) {
      veto('V1', null, `the site answered this audit with HTTP ${main.status}${main.headers.get('cf-mitigated') ? ' (bot challenge)' : ''}; nothing about the page itself was measured`);
      notes.push('Bot protection or access control blocked the audit. Allow this machine, or audit a preview URL or the local project.');
      return finish();
    }
    const pageUrl = main.error ? url : main.url;
    const origin = new URL(pageUrl).origin;
    const https = pageUrl.startsWith('https:');

    // ---- Browser load ----------------------------------------------------------------------
    const { context, page } = await newPage(browser, { viewport: { width: 1280, height: 800 } });
    const requests = []; const failures = []; const responses = []; const consoleErrors = []; const pageErrors = []; const sheets = [];
    const sameOrigin = (u) => { try { return new URL(u).origin === origin; } catch { return true; } };
    page.on('request', (r) => requests.push(r.url()));
    page.on('requestfailed', (r) => failures.push({ url: r.url(), type: r.resourceType(), error: r.failure()?.errorText ?? '', own: sameOrigin(r.url()) }));
    page.on('websocket', (w) => requests.push(w.url()));
    page.on('response', (r) => {
      responses.push({ url: r.url(), status: r.status(), type: r.request().resourceType(), own: sameOrigin(r.url()), headers: r.headers(), main: r.request().isNavigationRequest() && r.frame() === page.mainFrame() });
      if (r.request().resourceType() === 'stylesheet') sheets.push(r.text().catch(() => ''));
    });
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push({ text: m.text().slice(0, 300), url: m.location().url }); });
    page.on('pageerror', (e) => pageErrors.push({ text: String(e.message ?? e).slice(0, 300), source: (e.stack ?? '').match(/https?:\/\/[^\s)]+/)?.[0]?.replace(/:\d+:\d+$/, '') ?? null }));

    let loadError = null;
    try {
      const { blocked } = await visit(page, url);
      if (blocked) {
        veto('V1', null, `${blocked}; nothing about the page itself was measured`);
        notes.push('Allow this machine, or audit a preview URL or the local project.');
        return finish();
      }
      await page.waitForFunction(() => globalThis.__v2p.visibleText().length > 50, null, { timeout: 5000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await settle(page);
    } catch (err) {
      loadError = err.message.split('\n')[0].replace(/https?:\/\/\S+/g, redactUrl);
    }
    if (loadError) {
      // A certificate problem hits every visitor; a refused or unresolved connection may just be this machine.
      const certificate = /ERR_CERT|ERR_SSL/.test(loadError);
      veto('V1', certificate ? false : null, loadError);
      if (certificate) veto('V2', false, loadError);
      return finish();
    }

    const d = await page.evaluate(collectPage);
    const visibleText = await page.evaluate(() => globalThis.__v2p.visibleText().length);
    const css = `${d.inlineCss}\n${(await Promise.all(sheets)).join('\n')}`;

    // ---- Vetos -----------------------------------------------------------------------------
    const status = responses.find((r) => r.main && r.status < 300 || r.main && r.status >= 400)?.status ?? main.status;
    const ownErrors = pageErrors.filter((e) => !e.source || sameOrigin(e.source));
    const v1 = [];
    if (!(status >= 200 && status < 300)) v1.push(`HTTP status ${status}`);
    if (visibleText <= 50) v1.push(`only ${visibleText} characters of visible text after loading`);
    if (ownErrors.length) v1.push({ uncaught_errors: ownErrors.slice(0, 5) });
    veto('V1', v1.length === 0, v1);
    if (pageErrors.length > ownErrors.length) notes.push(`${pageErrors.length - ownErrors.length} uncaught error(s) in third-party scripts (not counted in V1)`);

    const insecure = [...new Set(requests.filter((r) => /^(http|ws):/i.test(r) && !isPrivateHost(new URL(r).hostname) && r !== url))];
    const localHost = !publicSite;
    veto('V2', localHost || (https && insecure.length === 0), !https ? 'the site is served over plain HTTP' : { insecure_requests: insecure.slice(0, 10).map(redactUrl) });
    veto('V3', d.title.length > 0, 'the page has no title');
    veto('V4', d.viewport !== null && !zoomLocked(d.viewport), d.viewport === null ? 'no viewport meta tag' : `zoom is locked: ${d.viewport}`);

    // ---- Raw HTML and crawl files ------------------------------------------------------------
    const blank = await context.newPage();
    const raw = await blank.evaluate(parseRaw, main.body);
    await blank.close();
    const measured = main.error === null;
    const title = d.title;
    gate('S1', rules.titleLengthOk(title), `${[...title].length} characters, needs 30–60: "${title}"`);
    gate('S2', measured ? rules.descriptionLengthOk(raw.description) : null, `${[...(raw.description ?? '')].length} characters, needs 50–160`);
    const ogMissing = ['title', 'description', 'image'].filter((k) => !raw.og[k]);
    gate('S3', measured ? ogMissing.length === 0 : null, `missing in the raw HTML: ${ogMissing.map((k) => `og:${k}`).join(', ')}`);
    gate('S4', measured ? !!raw.canonicals[0]?.trim() : null, 'no canonical link in the raw HTML');
    const headerBytes = [...main.headers].reduce((n, [k, v]) => n + k.length + v.length + 4, 0);
    gate('S6', measured ? main.bytes + headerBytes <= CRAWL_LIMIT : null, `${main.bytes + headerBytes} bytes including headers, Googlebot stops at ${CRAWL_LIMIT}`);
    gate('A3', !!d.lang?.trim(), 'the <html> element has no lang attribute');

    const robots = await request(`${origin}/robots.txt`);
    const candidates = rules.sitemapCandidates(rules.isRobots(robots) ? robots.body : '', pageUrl, mode);
    let sitemap = null;
    let sitemapUnknown = false;
    for (const c of candidates) {
      const res = await request(c);
      if (res.error) sitemapUnknown = true;
      if (rules.isSitemap(res)) { sitemap = c; break; }
    }
    const crawl = [];
    if (!rules.isRobots(robots)) crawl.push(robots.status === 200 ? 'robots.txt answers with an HTML page' : `robots.txt: HTTP ${robots.status}`);
    if (!sitemap) crawl.push(`no XML sitemap at ${candidates.map((c) => new URL(c).pathname).join(', ')}`);
    gate('S5', robots.error || (!sitemap && sitemapUnknown) ? null : crawl.length === 0, crawl);

    // ---- Headers ---------------------------------------------------------------------------
    const headerState = (ok) => (measured ? ok : null);
    const sec = rules.securityHeaderChecks(main.headers);
    gate('Sec1', headerState(!sec.hsts), 'no Strict-Transport-Security header');
    gate('Sec2', headerState(!sec['x-content-type-options']), 'no X-Content-Type-Options: nosniff header');
    gate('Sec3', headerState(!sec['referrer-policy']), 'no Referrer-Policy header');
    const compressed = rules.compressionOk(main.headers, main.bytes);
    gate('R3', headerState(compressed), `no Content-Encoding on ${main.bytes} bytes of HTML`);
    for (const [id, severity] of Object.entries(sec)) check(`security/${id}`, measured ? severity : 'inconclusive', `missing or incomplete: ${id === 'hsts' ? 'strict-transport-security' : id}`);
    let redirect = null;
    if (https) {
      const plain = await request(url.replace(/^https:/, 'http:').replace(/:443\b/, ''), { redirect: 'manual' });
      redirect = plain.error ? null : [301, 302, 307, 308].includes(plain.status) && /^https:/i.test(plain.headers.get('location') ?? '') ? null : 'HIGH';
    } else if (!localHost) redirect = 'CRITICAL';
    check('security/https-redirect', redirect, 'http:// is not redirected to https://');
    const cookies = rules.cookieProblems(main.headers.getSetCookie?.() ?? [], https);
    check('security/cookie-flags', cookies.length ? 'MEDIUM' : null, cookies);
    const staticInsecure = https ? raw.insecure : [];
    check('security/mixed-content', https && insecure.length ? 'CRITICAL' : staticInsecure.length ? 'MEDIUM' : null, [...insecure.map(redactUrl), ...staticInsecure].slice(0, 10));

    // ---- Robustness ------------------------------------------------------------------------
    // Failed loads show up on the console too; R4 owns those.
    const own = consoleErrors.filter((e) => !/^Failed to load resource/.test(e.text) && sameOrigin(e.url) && !(local && rules.PLATFORM_PATH.test(`${e.text} ${e.url}`)));
    gate('R1', own.length === 0, own.slice(0, 5).map((e) => ({ text: e.text, source: redactUrl(e.url) })));
    check('robustness/console-errors', own.length ? 'HIGH' : null, own.slice(0, 5).map((e) => e.text));
    const online = failures.some((f) => !f.own) ? await isOnline() : true;
    const failed = failures.map((f) => ({ ...f, state: rules.failedLoad(f, online) }));
    const broken = [
      ...responses.filter((r) => rules.brokenResponse(r, local)).map((r) => ({ url: redactUrl(r.url), status: r.status, type: r.type })),
      ...failed.filter((f) => f.state === 'broken').map((f) => ({ url: redactUrl(f.url), error: f.error, type: f.type })),
    ];
    const unknown = failed.filter((f) => f.state === 'unknown').map((f) => ({ url: redactUrl(f.url), error: f.error, type: f.type }));
    gate('R4', broken.length ? false : unknown.length ? null : true, (broken.length ? broken : unknown).slice(0, 10));
    const missing = await request(`${origin}/this-page-does-not-exist-404-test`);
    gate('R2', missing.error ? null : missing.status === 404, `an unknown path answers HTTP ${missing.status}`);
    const recovery = { links: (missing.body.match(/<a\s[^>]*href=/gi) ?? []).length, text: missing.body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length };
    check('robustness/custom-404', missing.error ? 'inconclusive' : missing.status !== 404 ? 'MEDIUM' : recovery.links > 0 && recovery.text >= 100 ? null : 'LOW', missing.status !== 404 ? `HTTP ${missing.status} instead of 404` : 'the 404 page gives visitors no way back into the site');
    check('robustness/compression', measured ? (compressed ? null : 'MEDIUM') : 'inconclusive', `${main.bytes} bytes uncompressed`);
    const uncached = responses.filter((r) => ['script', 'stylesheet', 'font', 'image'].includes(r.type) && r.status === 200 && sameOrigin(r.url) && !r.headers['cache-control'] && !r.headers.etag);
    check('robustness/caching-headers', uncached.length ? 'MEDIUM' : null, uncached.slice(0, 5).map((r) => redactUrl(r.url)));
    const moves = /(?:^|[;{\s])(animation|transition)(-name|-property)?\s*:\s*(?!none)/.test(css);
    check('robustness/reduced-motion', moves && !/prefers-reduced-motion/.test(css) ? 'LOW' : null, 'animations or transitions without a prefers-reduced-motion rule');
    check('robustness/viewport-meta', /width\s*=\s*device-width/i.test(d.viewport ?? '') ? null : 'HIGH', d.viewport ?? 'missing');
    check('robustness/noscript', measured && raw.textLength < 200 && raw.noscriptLength < 20 ? 'LOW' : null, `${raw.textLength} characters of text without JavaScript, and no <noscript> message`);
    check('robustness/transition-all', /transition(-property)?\s*:\s*all\b/i.test(css) ? 'LOW' : null, 'transition: all in a stylesheet');
    const dark = d.darkBackground || /prefers-color-scheme:\s*dark/.test(css);
    check('robustness/color-scheme', dark && d.colorScheme === 'normal' ? 'LOW' : null, 'dark theme without color-scheme on <html>');
    check('robustness/centered-text', d.centered.count === 0 ? null : d.centered.count > d.centered.total / 2 ? 'MEDIUM' : 'LOW', d.centered);
    check('robustness/justified-text', d.justified.length ? 'LOW' : null, d.justified.slice(0, 5));
    const fields = d.inputs.flatMap((i) => {
      const out = [];
      if (['email', 'tel', 'name', 'address'].includes(i.kind) && !i.autocomplete) out.push('no autocomplete');
      if (i.type === 'text' && ['email', 'tel', 'url'].includes(i.kind)) out.push(`type="text", expected "${i.kind}"`);
      return out.length ? [{ selector: i.selector, problems: out }] : [];
    });
    check('robustness/form-autocomplete', fields.length ? 'MEDIUM' : null, fields.slice(0, 8));
    const names = rules.linkNameProblems(d.links.filter((l) => l.visible && l.name && /^https?:/.test(l.href)));
    check('robustness/link-names', names.generic.length + names.ambiguous.length + names.mismatch.length ? 'MEDIUM' : null, { generic: names.generic.slice(0, 5), same_name_different_target: names.ambiguous.slice(0, 5), label_not_in_name: names.mismatch.slice(0, 5) });
    check('robustness/reading-order', d.reordered.length ? 'MEDIUM' : null, d.reordered.slice(0, 5));

    // ---- Assets ----------------------------------------------------------------------------
    await group('assets', async () => {
      const favicon = d.icon ? true : await request(`${origin}/favicon.ico`).then((r) => (r.error ? null : r.status === 200 && !/html/.test(r.headers.get('content-type') ?? '')));
      gate('As1', favicon, 'no icon link and no /favicon.ico');
      check('assets/favicon', favicon === null ? 'inconclusive' : favicon ? null : 'MEDIUM', 'missing');
      const typeOf = new Map(responses.map((r) => [r.url, { type: r.headers['content-type'] ?? '', bytes: Number(r.headers['content-length'] ?? 0) }]));
      const heavy = d.images.filter((i) => /image\/(png|jpe?g|gif)/.test(typeOf.get(i.current)?.type ?? '') && (typeOf.get(i.current).bytes === 0 || typeOf.get(i.current).bytes > 20000));
      check('assets/image-formats', heavy.length ? 'MEDIUM' : null, heavy.slice(0, 8).map((i) => ({ src: redactUrl(i.current), bytes: typeOf.get(i.current).bytes })));
      const oversized = d.images.filter((i) => i.visible && !i.responsive && i.natural > 800 && i.width > 0 && i.natural > i.width * 2);
      check('assets/responsive-images', oversized.length ? 'MEDIUM' : null, oversized.slice(0, 8).map((i) => ({ src: redactUrl(i.current), natural: i.natural, displayed: i.width })));
      const faces = css.match(/@font-face\s*{[^}]*}/g) ?? [];
      const blocking = faces.filter((f) => /url\(/.test(f) && !/font-display\s*:\s*(swap|optional|fallback)/.test(f));
      check('assets/font-loading', blocking.length ? 'LOW' : null, `${blocking.length} of ${faces.length} @font-face rules without font-display`);
      check('assets/apple-touch-icon', raw.appleIcon ? null : 'LOW', 'missing');
      check('assets/manifest', raw.manifest ? null : 'LOW', 'missing');
      check('assets/theme-color', raw.themeColor ? null : 'LOW', 'missing');
      const faked = rules.synthesizedFonts(d.fonts.requested, d.fonts.faces);
      check('assets/fake-bold-italic', faked.length ? 'MEDIUM' : null, faked);
      check('assets/font-sprawl', d.fonts.families.length > 3 ? 'MEDIUM' : d.fonts.families.length > 2 ? 'LOW' : null, d.fonts.families);

    });

    // Links the page points to. request() refuses private addresses during a live audit.
    await group('links', async () => {
      const webLinks = d.links.filter((l) => /^https?:/i.test(l.href));
      const malformed = webLinks.filter((l) => !parseUrl(l.href));
      const targets = [...new Map(webLinks.filter((l) => parseUrl(l.href)).map((l) => [l.href.split('#')[0], l])).entries()]
        .filter(([href]) => href !== pageUrl).slice(0, 50);
      const states = await pool(targets, 6, async ([href]) => {
        const head = await request(href, { method: 'HEAD', timeout: 10000 });
        return rules.linkState(head) === 'ok' ? 'ok' : rules.linkState(await request(href, { timeout: 10000 }));
    });
    const dead = targets.filter((_, i) => states[i] === 'broken').map(([href, l]) => ({ url: redactUrl(href), selector: l.selector, internal: sameOrigin(href) }))
      .concat(malformed.map((l) => ({ url: l.raw, selector: l.selector, internal: true, reason: 'not a valid address' })));
    check('assets/broken-links', dead.length ? (dead.some((l) => l.internal) ? 'HIGH' : 'MEDIUM') : null, dead);
    const unverified = states.filter((s) => s === 'unverified').length;
    if (unverified) notes.push(`${unverified} of ${targets.length} links could not be verified (blocked, rate-limited, private, or timed out)`);
    });

    // ---- AI slop ---------------------------------------------------------------------------
    await group('placeholder checks', async () => {
      const placeholderLinks = d.links.map((l) => ({ ...l, reason: rules.placeholderUrl(l.raw, origin) })).filter((l) => l.reason);
      const placeholderSources = d.images.map((i) => ({ selector: i.selector, raw: i.src, region: 'main', reason: rules.placeholderUrl(i.src, origin) })).filter((i) => i.reason);
      const urls = [...placeholderLinks, ...placeholderSources].map((l) => ({ selector: l.selector, value: l.raw, reason: l.reason, region: l.region }));
      gate('AI2', urls.length === 0, urls.slice(0, 8));
      check('aislop/placeholder-urls', urls.length ? (urls.some((u) => u.region !== 'footer') ? 'HIGH' : 'MEDIUM') : null, urls.slice(0, 8));
      const fakes = d.images.map((i) => ({ selector: i.selector, src: i.src, reason: rules.placeholderImage(i.src, i) })).filter((i) => i.reason);
      gate('AI3', fakes.length === 0, fakes.slice(0, 8));
      check('aislop/placeholder-images', fakes.length ? 'HIGH' : null, fakes.slice(0, 8));

      const alts = d.images.filter((i) => i.visible).map((i) => ({ selector: i.selector, alt: i.alt, ...rules.altProblem(i) })).filter((i) => i.severity);
      const reuse = new Map();
      for (const i of d.images) if (i.alt?.trim()) reuse.set(i.alt.trim(), new Set([...(reuse.get(i.alt.trim()) ?? []), i.src]));
      for (const [alt, srcs] of reuse) if (srcs.size >= 3) alts.push({ alt, severity: 'MEDIUM', reason: `same alt on ${srcs.size} different images` });
      check('aislop/alt-text-quality', alts.length ? alts.map((a) => a.severity) : null, alts.slice(0, 8));

    });

    await group('meta tags', async () => {
      const metaProblems = [];
      const metaSeverity = [];
      const problem = (severity, text) => { metaSeverity.push(severity); metaProblems.push(text); };
      const hostOf = (v) => { try { return new URL(v, pageUrl).hostname.replace(/^www\./, ''); } catch { return null; } };
      const here = new URL(pageUrl).hostname.replace(/^www\./, '');
      if (raw.og.image) {
        const image = parseUrl(raw.og.image, pageUrl);
        const target = local && image ? origin + image.pathname : image?.href;
        if (!image) problem('HIGH', `og:image is not a valid address: ${raw.og.image}`);
        else if (local || !isPrivateHost(new URL(target).hostname)) {
          const res = await request(target);
          if (!res.error && (res.status >= 400 || /html/.test(res.headers.get('content-type') ?? ''))) problem('HIGH', `og:image does not load: ${redactUrl(target)} (HTTP ${res.status})`);
        } else problem('HIGH', `og:image points at a development host: ${raw.og.image}`);
      }
      if (!local && raw.og.url && hostOf(raw.og.url) !== here) problem('HIGH', `og:url points at another host: ${raw.og.url}`);
      if (raw.canonicals.length > 1) problem('HIGH', `${raw.canonicals.length} canonical links`);
      if (!local && raw.canonicals[0] && hostOf(raw.canonicals[0]) !== here) problem('HIGH', `canonical points at another host: ${raw.canonicals[0]}`);
      const orgs = new Set(raw.jsonld.filter((n) => /Organization/.test(n.type) && n.name).map((n) => n.name));
      if (orgs.size > 1) problem('MEDIUM', `conflicting Organization names in JSON-LD: ${[...orgs].join(', ')}`);
      if (raw.jsonld.some((n) => n.invalid)) problem('MEDIUM', 'JSON-LD block that does not parse');
      check('aislop/hallucinated-meta', metaSeverity.length ? metaSeverity : null, metaProblems);

    });

    await group('builder leftovers', async () => {
      const leftovers = [];
      const leftoverSeverity = [];
      const leftover = (severity, text) => { leftoverSeverity.push(severity); leftovers.push(text); };
      if (rules.isScaffoldTitle(title, host)) leftover('HIGH', `scaffold title: "${title}"`);
      if (rules.isScaffoldDescription(raw.description)) leftover('HIGH', `scaffold description: "${raw.description}"`);
      if (/^lovable$/i.test(raw.author ?? '')) leftover('MEDIUM', 'meta author is "Lovable"');
      if ([raw.og.image, raw.twitter.image].some((v) => /lovable\.dev/i.test(v ?? ''))) leftover('MEDIUM', 'preview image hosted on lovable.dev');
      if (/\/vite\.svg$/.test(raw.icon ?? '')) leftover('LOW', 'default /vite.svg favicon');
      if (raw.builder.scripts.length) leftover('LOW', `builder script: ${raw.builder.scripts[0]}`);
      if (raw.builder.attributes) leftover('LOW', `${raw.builder.attributes} elements with editor tagging attributes`);
      if (d.badge.length) leftover('LOW', `builder badge (remove if not intended): ${d.badge[0]}`);
      check('aislop/builder-leftovers', leftoverSeverity.length ? leftoverSeverity : null, leftovers);

    });

    const twins = [];
    for (let i = 0; i < d.sections.length; i++) for (let j = i + 1; j < d.sections.length; j++) {
      const s = rules.similarity(d.sections[i].text, d.sections[j].text);
      if (s >= 0.8) twins.push({ a: d.sections[i].selector, b: d.sections[j].selector, similarity: Math.round(s * 100) / 100 });
    }
    check('aislop/duplicate-sections', twins.length ? 'MEDIUM' : null, twins.slice(0, 5));

    // ---- For a reader ----------------------------------------------------------------------
    const ask = (id, question, candidates) => { if (candidates.length) review[id] = { question, candidates }; else checks[id] = null; };
    const suspects = d.textBlocks.map((b) => ({ ...b, match: rules.matchPlaceholderText(b.text) })).filter((b) => b.match);
    const innermost = suspects.filter((s, i) => !suspects.some((o, j) => j !== i && o.match === s.match && o.text.length < s.text.length && s.text.includes(o.text)));
    ask('aislop/placeholder-text', 'Is any of this unfinished copy? null when every match only talks about placeholders or is meant (a real "coming soon"); HIGH in a headline, hero or main CTA; MEDIUM elsewhere.', innermost.slice(0, 12).map(({ selector, tag, text, match }) => ({ selector, tag, match, text: text.slice(0, 200) })));
    const social = d.textBlocks.filter((b) => (rules.FAKE_AUTHOR.test(b.text) || rules.TRUST_CLAIM.test(b.text)) && b.text.length < 300);
    ask('aislop/fake-social-proof', 'Do these testimonials, logos or "trusted by" claims look invented? null when plausible or backed by a source; HIGH for invented testimonials; MEDIUM for claims or logo walls without any source.', social.slice(0, 10).map(({ selector, text }) => ({ selector, text: text.slice(0, 200) })));

    await group('controls', async () => {
      const listeners = await clickListeners(context, page, d.candidates.length);
      const controls = d.candidates.map((c, i) => ({ ...c, handled: c.handled || listeners.direct[i] }));
      const known = listeners.delegated && !d.reactPage ? 'a page-wide click listener exists, so it may be handled there' : 'no click or submit handler found';
      const slim = ({ kind, selector, text, region }) => ({ kind, selector, text, region });
      ask('aislop/dead-controls', `Does the visitor get nothing from these controls (${known})? null when they work or are decorative; HIGH for a primary CTA, navigation or form; MEDIUM elsewhere. Check the source or the page before deciding.`,
        controls.filter((c) => !c.handled && !/non-link$/.test(c.kind)).slice(0, 15).map(slim));
      ask('aislop/fake-navigation', 'Do any of these navigate through JavaScript where a real <a href> belongs? null for toggles, sliders, cards with their own link; HIGH in primary navigation or CTAs; MEDIUM elsewhere.',
        controls.filter((c) => c.handled && c.kind.endsWith('non-link')).slice(0, 15).map(slim));
    });

    // ---- Semantics and W3C -----------------------------------------------------------------
    const structure = [...rules.headingProblems(d.headings), ...(d.hasMain ? [] : ['no <main> landmark'])];
    check('html/semantic-structure', structure.length ? (structure.length > 1 ? 'MEDIUM' : 'LOW') : null, structure);
    const nu = process.env.VIBE2PROD_NU_URL;
    const consent = opts.w3c ? opts.w3c === 'yes' : !local && publicSite;
    if (!nu && !consent) {
      gate('H1', null, 'not sent to validator.w3.org: the page is not public and the user has not agreed');
    } else {
      const res = await request(nu || NU_PUBLIC, { method: 'POST', headers: { 'content-type': 'text/html; charset=utf-8' }, body: main.body, timeout: 40000, redirect: 'manual' });
      let messages = null;
      try { messages = res.status === 200 ? JSON.parse(res.body).messages : null; } catch {}
      if (!Array.isArray(messages)) gate('H1', null, `the W3C validator is unavailable (${res.error ?? `HTTP ${res.status}`})`);
      else {
        const w3c = rules.splitW3c(messages);
        const show = (list) => list.slice(0, 8).map((m) => ({ line: m.lastLine, message: m.message }));
        gate('H1', w3c.errors.length === 0, { count: w3c.errors.length, errors: show(w3c.errors) });
        check('html/html-errors', w3c.errors.length ? 'HIGH' : null, show(w3c.errors));
        check('html/html-warnings', w3c.warnings.length ? 'LOW' : null, show(w3c.warnings));
        check('html/css-messages', w3c.css_other.length ? 'LOW' : null, show(w3c.css_other));
        if (w3c.css_vocabulary.length) notes.push(`${w3c.css_vocabulary.length} CSS vocabulary messages from the W3C validator ignored (its CSS database lags browsers)`);
      }
    }
    for (const id of ['html-errors', 'html-warnings', 'css-messages']) if (!(`html/${id}` in checks)) checks[`html/${id}`] = 'inconclusive';

    // ---- axe, then the probes that change the page --------------------------------------------
    const { default: AxeBuilder } = loadPackage('@axe-core/playwright');
    let axe = null;
    try { axe = await new AxeBuilder({ page }).analyze(); } catch (err) { notes.push(`axe-core failed: ${err.message.split('\n')[0]}`); }
    for (const [id, impact] of [['A1', 'critical'], ['A2', 'serious']]) {
      const hits = axe?.violations.filter((v) => v.impact === impact) ?? [];
      gate(id, axe ? hits.length === 0 : null, hits.map((v) => ({ rule: v.id, help: v.help, url: v.helpUrl, nodes: v.nodes.length, example: v.nodes[0]?.target?.join(' ') })));
    }

    const probe = async (ids, fn) => { try { await fn(); } catch (err) { for (const id of ids) checks[id] = 'inconclusive'; notes.push(`${ids.join(', ')}: ${err.message.split('\n')[0]}`); } };
    await probe(['robustness/text-zoom'], async () => {
      const zoom = await page.evaluate(probeTextZoom);
      check('robustness/text-zoom', zoom.overflow ? 'HIGH' : zoom.clipped.length + zoom.overlaps.length ? 'MEDIUM' : null, zoom);
    });
    await probe(['robustness/focus-visibility', 'robustness/focus-obscured'], async () => {
      await page.evaluate(prepareFocusWalk);
      const steps = [];
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        const step = await page.evaluate(() => globalThis.__v2p.state.focusStep());
        if (!step) break;
        steps.push(step);
      }
      const suspects = steps.filter((s) => s.unchanged).slice(0, 12);
      const invisible = [];
      for (const [i, s] of suspects.entries()) if (!(await looksDifferent(page, i))) invisible.push(s.selector);
      check('robustness/focus-visibility', invisible.length ? 'HIGH' : null, { count: invisible.length, of: steps.length, selectors: invisible.slice(0, 8) });
      const covered = steps.filter((s) => s.obscuredBy).map((s) => ({ selector: s.selector, covered_by: s.obscuredBy }));
      check('robustness/focus-obscured', covered.length ? 'HIGH' : null, covered.slice(0, 8));
    });
    await probe(['robustness/paste-blocking'], async () => {
      const blocked = await page.evaluate(probePaste);
      check('robustness/paste-blocking', blocked.length ? 'MEDIUM' : null, blocked);
    });

    // ---- Unscored extras ---------------------------------------------------------------------
    const seo = [];
    if (raw.description && [...raw.description].length < 120 && gates.S2 === 'pass') seo.push('meta description under 120 characters: search engines show more');
    for (const k of ['url', 'type']) if (!raw.og[k]) seo.push(`og:${k} missing`);
    if (!raw.twitter.card) seo.push('twitter:card missing');
    if (!raw.jsonld.length) seo.push('no structured data (JSON-LD)');
    if (sitemap) notes.push(`sitemap: ${redactUrl(sitemap)}`);

    finish({
      seo_hints: seo, axe_version: axe?.testEngine?.version ?? null,
      ...(opts.agents && { agent_readiness: await agentReadiness({ url: pageUrl, origin, raw, robots, missing, recovery, webmcp: d.webmcp }) }),
    });
  } finally {
    await browser.close();
  }
}

// Computed styles miss focus effects drawn elsewhere (siblings, pseudo-elements, scripts), so a
// suspect only counts when two screenshots of its surroundings are identical.
async function looksDifferent(page, index) {
  const clip = await page.evaluate((i) => {
    const el = globalThis.__v2p.state.unseen[i];
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    el.blur();
    const r = el.getBoundingClientRect();
    const x = Math.max(0, r.left - 12); const y = Math.max(0, r.top - 12);
    return { x, y, width: Math.min(innerWidth, r.right + 12) - x, height: Math.min(innerHeight, r.bottom + 12) - y };
  }, index);
  if (clip.width < 1 || clip.height < 1) return true;
  const before = await page.screenshot({ clip });
  await page.evaluate((i) => globalThis.__v2p.state.unseen[i].focus({ preventScroll: true }), index);
  await page.waitForTimeout(100);
  return !before.equals(await page.screenshot({ clip }));
}

// Listeners attached with addEventListener are only visible through the DevTools protocol.
async function clickListeners(context, page, count) {
  const cdp = await context.newCDPSession(page);
  const has = async (expression) => {
    const { result } = await cdp.send('Runtime.evaluate', { expression });
    if (!result.objectId) return false;
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
    // waitForFunction leaves Playwright's own listeners on window, marked by this event type.
    const tool = listeners.find((l) => l.type.startsWith('__playwright'))?.scriptId;
    return listeners.some((l) => l.scriptId !== tool && ['click', 'mousedown', 'pointerdown', 'pointerup', 'submit'].includes(l.type));
  };
  const direct = [];
  for (let i = 0; i < count; i++) direct.push(await has(`globalThis.__v2p.state.candidates[${i}]`));
  const delegated = (await has('document')) || (await has('document.body')) || (await has('window'));
  await cdp.detach();
  return { direct, delegated };
}

// Cat 11, report-only (references/cat-11-agent-readiness.md).
async function agentReadiness({ url, origin, raw, robots, missing, recovery, webmcp }) {
  const llms = await request(`${origin}/llms.txt`);
  const present = llms.status === 200 && /^text\/(plain|markdown)/.test(llms.headers.get('content-type') ?? '');
  const md = await request(url, { headers: { accept: 'text/markdown' } });
  const identity = raw.jsonld.find((n) => /Organization|LocalBusiness|Person|WebSite/.test(n.type));
  const AGENTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider', 'meta-externalagent', 'Meta-ExternalFetcher', 'Amazonbot', 'anthropic-ai', 'Claude-Web'];
  const blocked = new Set();
  let group = []; let open = false;
  for (const line of robots.body.split('\n')) {
    const m = line.match(/^\s*(user-agent|disallow)\s*:\s*(\S*)/i);
    if (!m) continue;
    if (/user-agent/i.test(m[1])) { if (!open) group = []; group.push(m[2]); open = true; } else { open = false; if (m[2] === '/') group.forEach((g) => blocked.add(g.toLowerCase())); }
  }
  return {
    AR1_llms_txt: present ? 'present' : 'missing',
    AR2_llms_txt_well_formed: !present ? 'n/a' : /^# /m.test(llms.body) && /\[[^\]]+\]\([^)]+\)/.test(llms.body) ? 'ok' : 'malformed',
    AR3_content_without_js: { pass: raw.hasH1 && raw.textLength >= 500, h1: raw.hasH1, characters: raw.textLength },
    AR4_recoverable_404: missing.status === 404 && recovery.links >= 1 && recovery.text >= 100,
    AR5_identity_fields: identity ? ['name', 'url', 'description', 'sameAs'].filter((k) => identity[k]?.length) : [],
    AR6_markdown_negotiation: /^text\/markdown/.test(md.headers.get('content-type') ?? '') && /accept/i.test(md.headers.get('vary') ?? ''),
    AR7_webmcp: { declarative_forms: webmcp.forms, imperative_api: webmcp.api ? 'browser supports it' : 'not observable' },
    ai_crawlers_disallowed: AGENTS.filter((a) => blocked.has(a.toLowerCase())),
    content_signals: robots.body.split('\n').filter((l) => /^\s*content-(signal|usage)\s*:/i.test(l)).map((l) => l.trim()),
  };
}

runMain(main);
