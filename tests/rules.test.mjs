import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as page from '../skills/vibe2prod/scripts/lib/page-rules.mjs';
import { guardNetwork, isPrivateHost, redactUrl, request } from '../skills/vibe2prod/scripts/lib/http.mjs';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareRuns, journalHome, newRunDir, pruneRuns } from '../skills/vibe2prod/scripts/lib/journal.mjs';
import { judgePerformance, scoreShares } from '../skills/vibe2prod/scripts/lib/lighthouse-rules.mjs';
import { fromPublicRegistry, lowestInRange, markDev, parseBunLock, parsePackageLock, parsePnpmLock, parseSpec, parseYarnLock } from '../skills/vibe2prod/scripts/lib/lockfile.mjs';
import { mergeParts, pendingReview } from '../skills/vibe2prod/scripts/lib/merge.mjs';
import { redactText, sanitize } from '../skills/vibe2prod/scripts/lib/redact.mjs';
import { judgeResponsive } from '../skills/vibe2prod/scripts/lib/responsive-rules.mjs';
import { pickRoutes } from '../skills/vibe2prod/scripts/lib/route-rules.mjs';
import { classifyLaunchError } from '../skills/vibe2prod/scripts/lib/runtime.mjs';
import { advisorySeverity, fixedVersion, gapSeverity, integritySeverity, nodeSupported } from '../skills/vibe2prod/scripts/lib/stack-rules.mjs';
import { detectBase, resolveFile } from '../skills/vibe2prod/scripts/lib/static-server.mjs';
import { findSupabase, rowCount } from '../skills/vibe2prod/scripts/lib/supabase-rules.mjs';

const res = (status, body = '', headers = {}) => ({ status, body, headers: new Headers(headers) });

test('sitemap: declared and default locations, never an app shell or a foreign host', () => {
  const robots = 'User-agent: *\nSitemap: https://www.site.test/sitemap-index.xml\nSitemap: http://169.254.169.254/latest';
  const remote = page.sitemapCandidates(robots, 'https://site.test/blog/', 'remote');
  assert.equal(remote[0], 'https://www.site.test/sitemap-index.xml');
  assert.ok(remote.includes('https://site.test/sitemap.xml'));
  assert.ok(!remote.some((u) => u.includes('169.254')));
  assert.equal(page.sitemapCandidates(robots, 'http://localhost:4173/', 'local')[0], 'http://localhost:4173/sitemap-index.xml');
  assert.equal(page.isSitemap(res(200, '<!doctype html><title>App</title>')), false);
  assert.equal(page.isSitemap(res(200, '<?xml version="1.0"?><sitemapindex xmlns="x"></sitemapindex>')), true);
  assert.equal(page.isRobots(res(200, '<!doctype html><title>App</title>')), false);
  assert.equal(page.isRobots(res(200, 'User-agent: *\nDisallow:')), true);
});

test('compression accepts zstd and tiny bodies', () => {
  assert.equal(page.compressionOk(new Headers({ 'content-encoding': 'zstd' }), 90000), true);
  assert.equal(page.compressionOk(new Headers(), 600), true);
  assert.equal(page.compressionOk(new Headers(), 90000), false);
});

test('frame-ancestors replaces X-Frame-Options', () => {
  assert.equal(page.securityHeaderChecks(new Headers({ 'content-security-policy': "frame-ancestors 'none'" }))['x-frame-options'], null);
  assert.equal(page.securityHeaderChecks(new Headers())['x-frame-options'], 'HIGH');
});

test('HttpOnly is expected of session cookies, not of CSRF cookies', () => {
  assert.deepEqual(page.cookieProblems(['csrf_token=1; Secure; SameSite=Lax'], true), []);
  assert.deepEqual(page.cookieProblems(['session=1; Secure; SameSite=Lax'], true), [{ cookie: 'session', missing: ['HttpOnly'] }]);
});

test('placeholder URLs', () => {
  const o = 'http://localhost:4173';
  for (const bad of ['https://example.com/x', 'https://www.yoursite.com', 'mailto:you@yoursite.com', 'mailto:name@company.com', 'tel:+1 555 555 5555', 'tel:+49 123 4567890', 'http://localhost:3000/a']) assert.ok(page.placeholderUrl(bad, o), bad);
  for (const good of ['/about', '#', '#faq', 'http://localhost:4173/about', 'https://examples.com', 'mailto:hi@site.test', 'tel:+49 511 4300', 'javascript:void(0)']) assert.equal(page.placeholderUrl(good, o), null, good);
});

test('placeholder images', () => {
  for (const bad of ['', '#', 'https://picsum.photos/200', '/placeholder.svg', '/placeholder-user.jpg', '/next.svg']) assert.ok(page.placeholderImage(bad), bad);
  for (const good of ['/hero.webp', '/img/globe.svg', 'data:image/png;base64,AA', '/placeholders-explained.png']) assert.equal(page.placeholderImage(good), null, good);
});

test('a todo app is not a leftover TODO', () => {
  assert.equal(page.matchPlaceholderText('The todo list for busy teams'), null);
  assert.equal(page.matchPlaceholderText('TODO: write the pricing copy'), 'TODO');
  assert.equal(page.matchPlaceholderText('Lorem ipsum dolor sit amet'), 'Lorem ipsum');
});

test('scaffold titles', () => {
  for (const t of ['Vite + React + TS', 'Create Next App', 'Astro', 'My Awesome Site']) assert.equal(page.isScaffoldTitle(t, 'site.test'), true, t);
  assert.equal(page.isScaffoldTitle('Astro', 'astro.build'), false);
  assert.equal(page.isScaffoldTitle('Astrology for beginners', 'site.test'), false);
});

test('alt text', () => {
  const p = (alt, src = '/a/hero-2.jpg', adjacent = '') => page.altProblem({ alt, src, adjacent })?.severity ?? null;
  assert.deepEqual([p('hero-2.jpg'), p('hero-2'), p('image'), p('Photo of a lake'), p('Sunset', '/a.jpg', 'Sunset')], ['MEDIUM', 'MEDIUM', 'MEDIUM', 'LOW', 'LOW']);
  assert.deepEqual([p(''), p(null), p('Two people reviewing a floor plan')], [null, null, null]);
});

test('W3C messages: CSS vocabulary lag is not an HTML error', () => {
  const w = page.splitW3c([{ type: 'error', message: 'CSS: “view-transition-name”: Property “view-transition-name” doesn’t exist.' }, { type: 'error', message: 'Stray end tag “div”.' }, { type: 'error', message: 'CSS: Parse Error.' }, { type: 'info', subType: 'warning', message: 'Section lacks heading.' }]);
  assert.deepEqual([w.errors.length, w.css_vocabulary.length, w.css_other.length, w.warnings.length], [1, 1, 1, 1]);
});

test('a blocked link is unverified, not broken', () => {
  assert.equal(page.linkState({ status: 403, error: null }), 'unverified');
  assert.equal(page.linkState({ status: 404, error: null }), 'broken');
  assert.equal(page.linkState({ status: null, error: 'TimeoutError' }), 'unverified');
});

test('private addresses and query values', () => {
  assert.deepEqual(['localhost', '127.0.0.1', '10.1.2.3', '192.168.0.4', '169.254.169.254', '[::1]'].map(isPrivateHost), Array(6).fill(true));
  assert.deepEqual(['site.test', '8.8.8.8', '172.32.0.1'].map(isPrivateHost), [false, false, false]);
  assert.equal(redactUrl('https://u:p@site.test/a?token=CANARY&x=1#frag'), 'https://site.test/a?token=…&x=…');
});

test('performance: no median means inconclusive, never failed', () => {
  assert.deepEqual(Object.values(judgePerformance(null).gates), Array(4).fill('inconclusive'));
  const r = judgePerformance({ score: 0.7, lcp: 3200, cls: 0.3, tbt: 100 });
  assert.deepEqual(r.gates, { P1: 'fail', P2: 'pass', P3: 'fail', P4: 'pass' });
});

test('Lighthouse shares add up to what the category lost', () => {
  const shares = scoreShares({ auditRefs: [{ id: 'a', weight: 3 }, { id: 'b', weight: 7 }, { id: 'c', weight: 0 }] }, { a: { score: 0, title: 'A' }, b: { score: 1 }, c: { score: 0 } });
  assert.deepEqual(shares, [{ id: 'a', title: 'A', share: 0.3, evidence: null }]);
});

test('a sandboxed browser is blocked, not missing', () => {
  assert.equal(classifyLaunchError("browserType.launch: EPERM: operation not permitted, mkdtemp '/var/x'"), 'blocked');
  assert.equal(classifyLaunchError('browserType.launch: Target page, context or browser has been closed'), 'blocked');
  assert.equal(classifyLaunchError("browserType.launch: Executable doesn't exist at /x"), 'missing');
});

const bp = (over = {}) => ({ viewport_meta: 'width=device-width', overflow: false, scroll_width: 320, client_width: 320, overflow_offenders: [], prose_font_sizes: {}, small_inputs: [], fixed_or_sticky: false, img_missing_dimensions: [], srcset_current: [], content_clipping: 0, content_clipping_selectors: [], tap_targets: { eligible_failing: 0, failing: [], excluded: {}, aaa: { pct: 100 } }, ...over });
const names = ['xs', 'sm', 'md', 'lg', 'xl'];

test('an observed overflow stands even when another breakpoint timed out', () => {
  const bps = { ...Object.fromEntries(names.map((n) => [n, bp()])), xs: bp({ overflow: true, scroll_width: 500, srcset_current: [{ key: 'img', src: 'a' }] }), xl: { error: 'timeout' } };
  const r = judgeResponsive(bps, '@media x{}', names);
  assert.equal(r.gates.Resp1, 'fail');
  assert.equal(r.checks['responsiveness/srcset-effectiveness'], 'inconclusive');
  const clean = judgeResponsive({ ...bps, xs: bp() }, '@media x{}', names);
  assert.equal(clean.gates.Resp1, 'inconclusive');
});

test('a sticky header that only exists on desktop is seen', () => {
  const bps = Object.fromEntries(names.map((n) => [n, bp({ viewport_meta: 'width=device-width, viewport-fit=cover', fixed_or_sticky: n === 'xl' })]));
  assert.equal(judgeResponsive(bps, '', names).checks['responsiveness/safe-area-inset'], 'LOW');
});

test('lockfiles', () => {
  assert.deepEqual(parsePackageLock(JSON.stringify({ packages: { '': { version: '1.0.0' }, 'node_modules/next': { version: '15.0.0' }, 'node_modules/a/node_modules/@x/b': { version: '2.0.0', dev: true } } })).map((p) => [p.name, p.version, p.dev, p.top]), [['next', '15.0.0', false, true], ['@x/b', '2.0.0', true, false]]);
  assert.deepEqual(parsePnpmLock("lockfileVersion: '9.0'\n\npackages:\n\n  '@babel/core@7.24.0':\n    resolution: {}\n\n  react@19.0.0:\n    resolution: {}\n\nsnapshots:\n\n  react@19.0.0: {}\n").map((p) => `${p.name}@${p.version}`), ['@babel/core@7.24.0', 'react@19.0.0']);
  assert.deepEqual(parseYarnLock('# yarn lockfile v1\n\n"@babel/core@^7.0.0", "@babel/core@^7.1.0":\n  version "7.24.0"\n\nreact@^19:\n  version "19.0.0"\n').map((p) => `${p.name}@${p.version}`), ['@babel/core@7.24.0', 'react@19.0.0']);
  assert.deepEqual(parseBunLock('{\n  "packages": {\n    "react": ["react@19.0.0", "", {}, "sha"],\n    "@x/y": ["@x/y@1.2.3", "", {}, "sha"],\n  }\n}').map((p) => `${p.name}@${p.version}`), ['react@19.0.0', '@x/y@1.2.3']);
  assert.equal(lowestInRange('^18.2.0'), '18.2.0');
  assert.equal(lowestInRange('>=22'), '22.0.0');
});

test('stack rules', () => {
  assert.deepEqual([gapSeverity('19.0.0', '19.0.4'), gapSeverity('19.0.0', '19.2.0'), gapSeverity('18.0.0', '19.0.0'), gapSeverity('12.0.0', '15.0.0'), gapSeverity('19.0.0', '19.0.0', 'use x')], [null, 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
  const schedule = { v26: { start: '2026-04-21', lts: '2026-10-27', end: '2029-04-30' }, v25: { start: '2025-10-15', end: '2026-06-01' }, v18: { start: '2022-04-19', lts: '2022-10-25', end: '2025-04-30' } };
  assert.equal(nodeSupported(26, schedule, '2026-06-01'), true);
  assert.equal(nodeSupported(25, schedule, '2026-05-01'), false);
  assert.equal(nodeSupported(18, schedule, '2026-06-01'), false);
  const vuln = { database_specific: { severity: 'CRITICAL' }, affected: [{ package: { name: 'next' }, ranges: [{ events: [{ introduced: '15.0.0' }, { fixed: '15.5.7' }] }, { events: [{ fixed: '14.2.1' }] }] }] };
  assert.equal(fixedVersion(vuln, 'next', '15.5.6'), '15.5.7');
  assert.equal(advisorySeverity(vuln, false), 'CRITICAL');
  assert.equal(advisorySeverity(vuln, true), 'LOW');
});

test('merging: missing parts are inconclusive, open questions are an error', () => {
  const m = mergeParts('remote', { page: { gates: { S1: 'pass' }, vetos: { V1: 'pass' }, checks: { 'aislop/placeholder-text': null } } });
  assert.equal(m.gates.S1, 'pass');
  assert.equal(m.gates.AI1, 'pass');
  assert.equal(m.gates.P1, 'inconclusive');
  assert.equal(m.vetos.V5, 'inconclusive');
  assert.equal(mergeParts('local', { stack: { skipped: true, checks: {} } }).categories.stack, null);
  assert.equal(mergeParts('local', {}).categories.stack.vulnerabilities, 'inconclusive');
  const parts = { page: { review: { 'aislop/placeholder-text': { question: 'Unfinished?', candidates: [1] } } } };
  assert.throws(() => mergeParts('remote', parts), /aislop\/placeholder-text: Unfinished\?/);
  assert.equal(mergeParts('remote', parts, { checks: { 'aislop/placeholder-text': 'HIGH' } }).gates.AI1, 'fail');
  assert.throws(() => mergeParts('remote', { page: { checks: { 'security/hsts': 'HIGH' } } }, { checks: { 'security/hsts': null } }), /not up for judgement/);
});

test('run comparison ignores other sites, other versions and unmeasured gates', () => {
  const run = (id, url, over = {}) => ({ run: id, url, mode: 'remote', skill_version: '1.0.0', readiness: 80, checks: {}, twoprod: { band: 'NOT YET', pct: 80, failed: [], vetos_failed: [], inconclusive: [] }, ...over });
  const old = run('20260101-000000', 'https://a.test/', { twoprod: { band: 'NOT YET', pct: 80, failed: ['S2', 'H1'], vetos_failed: [], inconclusive: [] } });
  const now = run('20260103-000000', 'https://a.test/', { twoprod: { band: 'READY', pct: 100, failed: [], vetos_failed: [], inconclusive: ['H1'] } });
  const c = compareRuns(now, [old, run('20260102-000000', 'https://b.test/')]);
  assert.equal(c.run, old.run);
  assert.deepEqual(c.gates_fixed, ['S2']);
  assert.equal(compareRuns(now, [{ ...old, skill_version: '0.9.2' }]).comparable, false);
});

test('routes stay on the site and away from links that do something', () => {
  assert.deepEqual(pickRoutes('https://s.test/', ['https://s.test/#top', 'https://s.test/about', 'https://s.test/about/', 'https://other.test/x', 'https://s.test/file.pdf', 'https://s.test/logout'], ['https://prod.test/pricing'], 5), ['https://s.test/about', 'https://s.test/pricing']);
});

test('Supabase details', () => {
  const s = findSupabase('u="https://abcdefghijklmnopqrst.supabase.co";k="sb_publishable_abcdefghijklmnopqrstuv";db.from("orders").select();fetch("/rest/v1/profiles")');
  assert.deepEqual([s.project, s.tables], ['https://abcdefghijklmnopqrst.supabase.co', ['orders', 'profiles']]);
  assert.deepEqual([rowCount('0-0/42'), rowCount('*/0'), rowCount(null)], [42, 0, null]);
});

test('failed loads: the site, this machine, or nobody is at fault', () => {
  const f = (over) => page.failedLoad({ type: 'script', error: 'net::ERR_NAME_NOT_RESOLVED', url: 'https://cdn.test/a.js', own: false, ...over }, over.online ?? true);
  assert.equal(f({}), 'broken');
  assert.equal(f({ online: false }), 'unknown');
  assert.equal(f({ error: 'net::ERR_TIMED_OUT' }), 'unknown');
  assert.equal(f({ error: 'net::ERR_ABORTED' }), null);
  assert.equal(f({ url: 'https://www.googletagmanager.com/gtm.js', error: 'net::ERR_CONNECTION_REFUSED' }), null);
  const r = (over, local = true) => page.brokenResponse({ type: 'script', status: 404, url: 'http://x.test/a.js', own: true, main: false, ...over }, local);
  assert.equal(r({}), true);
  assert.equal(r({ url: 'http://x.test/_vercel/insights/script.js' }), false);
  assert.equal(r({ url: 'http://x.test/_vercel/insights/script.js' }, false), true);
  assert.equal(r({ type: 'fetch', status: 401 }), false);
  assert.equal(r({ type: 'fetch', status: 500 }), true);
});

test('an image filled in later is no placeholder, a visible gap is', () => {
  assert.equal(page.placeholderImage(null, { alt: '', rendered: false }), null);
  assert.equal(page.placeholderImage(null, { alt: '' }), null);
  assert.equal(page.placeholderImage(null, { alt: 'Our team' }), 'empty image source');
  assert.equal(page.placeholderImage(''), 'empty image source');
});

test('redaction: keys and query values leave no trace, the rest stays readable', () => {
  const key = ['sk_', 'live_', '51HqLyjWDarjtT1zdp7dc'].join('');
  const out = redactText(`API failed https://user:pw@site.test/api?token=CANARY&page=2 with ${key} (HTTP 500)`);
  assert.equal(out, 'API failed https://site.test/api?token=…&page=… with [stripe-secret] (HTTP 500)');
  assert.deepEqual(sanitize({ a: [`x?k=v`], n: 3, z: null }), { a: ['x?k=…'], n: 3, z: null });
  assert.equal(redactText('https://site.test/?user+id=CANARY&q=abc(def)CANARY#access_token=CANARY'), 'https://site.test/?user+id=…&q=…');
  const pem = ['-----BEGIN PRIVATE', ' KEY-----\n', `${'QUJD'.repeat(16)}\n`.repeat(20), '-----END PRIVATE', ' KEY-----'].join('');
  assert.equal(redactText(`key: ${pem} end`), 'key: [private-key] end');
  assert.ok(!redactText(pem.slice(0, 300)).includes('QUJD'));
  assert.equal(redactText('width=device-width, initial-scale=1'), 'width=device-width, initial-scale=1');
});

test('a live audit never reaches private addresses', async () => {
  for (const h of ['localhost.', 'nas.lan', 'fritz.box', 'router', '100.100.1.1', '10.0.0.1']) assert.equal(isPrivateHost(h), true, h);
  for (const h of ['site.test', '100.128.0.1', '8.8.8.8']) assert.equal(isPrivateHost(h), false, h);
  await guardNetwork('https://8.8.8.8/');
  try { assert.equal((await request('http://127.0.0.1:9/')).error, 'PRIVATE_ADDRESS'); } finally { await guardNetwork('http://localhost/'); }
});

test('run directories: nothing outside .vibe2prod is written or deleted', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'v2p-home-'));
  const backups = join(tmp, 'backups', 'artifacts');
  mkdirSync(join(backups, '20260101-000000'), { recursive: true });
  assert.equal(journalHome(join(backups, '20260101-000000')), null);

  // A cloned project may ship .vibe2prod or its contents as links.
  const cloned = join(tmp, 'cloned');
  mkdirSync(join(cloned, '.vibe2prod'), { recursive: true });
  symlinkSync(backups, join(cloned, '.vibe2prod', 'artifacts'));
  assert.throws(() => newRunDir(cloned), /symbolic link/);
  assert.throws(() => journalHome(join(cloned, '.vibe2prod', 'artifacts', '20260101-000000')), /symbolic link/);

  // Only runs of its own are pruned.
  const home = join(tmp, 'own', '.vibe2prod');
  for (let i = 0; i < 14; i++) {
    const dir = join(home, 'artifacts', `202601${String(i + 10)}-000000`);
    mkdirSync(dir, { recursive: true });
    if (i !== 0) writeFileSync(join(dir, 'run.json'), '{}');
  }
  pruneRuns(home);
  assert.equal(readdirSync(join(home, 'artifacts')).length, 11);
  assert.ok(existsSync(join(home, 'artifacts', '20260110-000000')));
});

test('dependencies: aliases, workspaces, private tarballs and development packages', () => {
  assert.deepEqual(parseSpec('my-react', 'npm:react@18.3.1'), { key: 'my-react', name: 'react', range: '18.3.1' });
  for (const spec of ['workspace:*', 'file:../x', 'github:a/b', 'a/b#main', 'git+ssh://x']) assert.equal(parseSpec('x', spec), null, spec);
  const v1 = parsePackageLock(JSON.stringify({ dependencies: { priv: { version: 'https://npm.corp.test/priv.tgz?sig=SECRET' }, ok: { version: '1.0.0', resolved: 'https://npm.corp.test/ok.tgz' } } }));
  assert.deepEqual(v1.map((p) => p.name), ['ok']);
  assert.equal(fromPublicRegistry(v1[0]), false);
  const [link] = parsePackageLock(JSON.stringify({ packages: { 'node_modules/@repo/ui': { link: true, resolved: 'packages/ui' } } }));
  assert.equal(fromPublicRegistry(link), false);

  const dev = (list, roots) => Object.fromEntries(markDev(list, roots).map((p) => [p.name, p.dev]));
  assert.deepEqual(dev(parsePnpmLock("packages:\n\n  /vite@4.0.0:\n    resolution: {}\n    dev: true\n\n  /react@18.0.0:\n    resolution: {}\n    dev: false\n"), []), { vite: true, react: false });
  const pnpm9 = "packages:\n\n  next@15.0.0:\n    resolution: {}\n\n  postcss@8.0.0:\n    resolution: {}\n\n  vitest@1.6.0:\n    resolution: {}\n\nsnapshots:\n\n  next@15.0.0(react@19.0.0):\n    dependencies:\n      postcss: 8.0.0\n\n  postcss@8.0.0: {}\n\n  vitest@1.6.0: {}\n";
  assert.deepEqual(dev(parsePnpmLock(pnpm9), ['next']), { next: false, postcss: false, vitest: true });
  const yarn = 'next@15.0.0:\n  version "15.0.0"\n  dependencies:\n    postcss "^8.0.0"\n\npostcss@^8.0.0:\n  version "8.0.0"\n\nvitest@^1:\n  version "1.6.0"\n';
  assert.deepEqual(dev(parseYarnLock(yarn), ['next']), { next: false, postcss: false, vitest: true });

  const [tarball] = parsePnpmLock("packages:\n\n  '@team/private@1.2.3':\n    resolution: {integrity: sha512-x, tarball: https://registry.corp.test/p.tgz}\n");
  assert.equal(fromPublicRegistry(tarball), false);
  const [berry] = parseYarnLock('"@team/private@npm:^1.0.0":\n  version: 1.2.3\n  resolution: "@team/private@npm:1.2.3::__archiveUrl=https%3A%2F%2Fregistry.corp.test%2Fp.tgz"\n');
  assert.equal(fromPublicRegistry(berry), false);
  const [bun] = parseBunLock('{\n  "packages": {\n    "@team/p": ["@team/p@1.2.3", "https://registry.corp.test/p.tgz", {}, "sha"],\n  }\n}');
  assert.equal(fromPublicRegistry(bun), false);

  assert.equal(integritySeverity({ name: 'made-up', exists: false }), 'CRITICAL');
  assert.equal(integritySeverity({ name: '@corp/ui', exists: false }), 'MEDIUM');
  assert.equal(integritySeverity({ name: '@corp/ui', exists: false, installed: true }), null);
});

test('static server: sub-path builds are recognised', () => {
  const dir = mkdtempSync(join(tmpdir(), 'v2p-base-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets', 'app.js'), '');
  writeFileSync(join(dir, 'index.html'), '<script type="module" src="/my-repo/assets/app.js"></script>');
  assert.equal(detectBase(dir), '/my-repo/');
  writeFileSync(join(dir, 'index.html'), '<script src="/assets/app.js"></script><script src="/gone.js"></script>');
  assert.equal(detectBase(dir), '/');
  assert.equal(resolveFile(dir, '/.git/HEAD'), null);
});

test('stand-ins from the secret scan are no open questions', () => {
  assert.deepEqual(pendingReview({ secrets: { review: [{ pattern: 'stripe-test-secret' }] }, page: { review: { 'aislop/placeholder-text': { question: '?' } } } }), { 'aislop/placeholder-text': { question: '?' } });
});

test('responses are cut off by their real size, not the announced one', async () => {
  const server = createServer((_, res) => { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(gzipSync(Buffer.alloc(500000))); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    assert.equal((await request(url, { maxBytes: 100000 })).error, 'TOO_LARGE');
    assert.equal((await request(url)).bytes, 500000);
  } finally { server.closeAllConnections(); server.close(); }
});
