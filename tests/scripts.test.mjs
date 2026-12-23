// Integration tests: run the measurement scripts against the eval fixtures.
// Skipped when the script runtime is missing (see scripts/check-runtime.mjs).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { newPage, visit } from '../skills/vibe2prod/scripts/lib/browser.mjs';
import { guardNetwork } from '../skills/vibe2prod/scripts/lib/http.mjs';
import { launchChromium } from '../skills/vibe2prod/scripts/lib/runtime.mjs';
import { VERSION } from '../skills/vibe2prod/scripts/lib/version.mjs';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scripts = join(root, 'skills', 'vibe2prod', 'scripts');
const fixtures = join(root, 'evals', 'fixtures');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

const servers = [];
const base = {};
let available = true;

// Serves one fixture at the server root, dotfiles included — like a misconfigured static host.
async function serve(dir) {
  const server = createServer((req, res) => {
    const path = join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = existsSync(path) && statSync(path).isDirectory() ? join(path, 'index.html') : path;
    if (!file.startsWith(dir) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}

before(async () => {
  try {
    await run(process.execPath, [join(scripts, 'check-runtime.mjs')]);
  } catch {
    available = false;
    return;
  }
  for (const name of ['sloppy-site', 'leaky-site', 'clean-site']) base[name] = await serve(join(fixtures, name));
});

after(() => servers.forEach((s) => s.close()));

async function script(name, ...args) {
  const { stdout } = await run(process.execPath, [join(scripts, name), ...args], { maxBuffer: 32 * 1024 * 1024, timeout: 180000 });
  return JSON.parse(stdout);
}

test('responsive: sloppy site overflows at xs, skip link and inline link do not fail Resp2', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const out = mkdtempSync(join(tmpdir(), 'v2p-resp-'));
  const r = await script('responsive.mjs', base['sloppy-site'], '--out', out);
  assert.equal(r.gates.Resp1, 'fail');
  assert.equal(r.breakpoints.xs.overflow, true);
  assert.equal(r.breakpoints.xl.overflow, false);
  assert.ok(r.breakpoints.xs.overflow_offenders.some((o) => o.selector.includes('hero-strip')));
  assert.equal(r.gates.Resp2, 'pass');
  assert.ok(r.breakpoints.xs.tap_targets.excluded.visually_hidden['1px'] >= 1);
  assert.ok(r.breakpoints.xs.tap_targets.excluded.inline >= 1);
  assert.ok(existsSync(join(out, 'responsive', 'xs.png')));
});

test('responsive: clean site passes both gates', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const out = mkdtempSync(join(tmpdir(), 'v2p-resp-'));
  const r = await script('responsive.mjs', base['clean-site'], '--out', out);
  assert.equal(r.gates.Resp1, 'pass');
  assert.equal(r.gates.Resp2, 'pass');
  assert.equal(r.checks['responsiveness/viewport-zoom-lock'], null);
  assert.equal(r.breakpoints.xs.img_missing_dimensions.length, 0);
});

test('secret scan: Supabase anon key alone does not fail V5', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const r = await script('secret-scan.mjs', base['sloppy-site']);
  assert.equal(r.v5, 'pass');
  assert.equal(r.secrets.length, 0);
  assert.ok(r.informational.some((i) => i.role === 'anon'));
});

test('secret scan: runtime-injected key and exposed .env fail V5 without printing the value', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const { stdout } = await run(process.execPath, [join(scripts, 'secret-scan.mjs'), base['leaky-site']], { timeout: 180000 });
  const r = JSON.parse(stdout);
  assert.equal(r.v5, 'fail');
  assert.ok(r.secrets.some((s) => s.pattern === 'openai'));
  assert.ok(r.exposed_files.some((f) => f.endsWith('/.env')));
  assert.ok(!stdout.includes('FIXTUREnotArealKEY'));
  assert.match(r.secrets[0].source, /^http/);
});

test('secret scan: SPA fallback answering 200 with HTML is not an exposed file', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const spa = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>App shell</title><p>hello</p>'); });
  await new Promise((r) => spa.listen(0, '127.0.0.1', r));
  try {
    const r = await script('secret-scan.mjs', `http://127.0.0.1:${spa.address().port}/`);
    assert.equal(r.exposed_files.length, 0);
    assert.equal(r.v5, 'pass');
  } finally {
    spa.close();
  }
});

test('gates.mjs rejects incomplete measurements with exit 2', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'v2p-gates-'));
  const file = join(dir, 'm.json');
  writeFileSync(file, JSON.stringify({ mode: 'remote', vetos: {}, gates: {} }));
  await assert.rejects(run(process.execPath, [join(scripts, 'gates.mjs'), file]), (err) => err.code === 2 && /missing gate results/.test(err.stderr));
});


// Serves handler(path) → { status, type, body, headers } or null for a 404.
async function site(handler) {
  const server = createServer((req, res) => {
    const r = handler(new URL(req.url, 'http://x').pathname) ?? { status: 404, body: '<!doctype html><title>Not found</title><p>nothing here</p>' };
    res.writeHead(r.status ?? 200, { 'content-type': r.type ?? 'text/html', ...r.headers });
    res.end(r.body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
const page = (body, head = '') => `<!doctype html><html lang="en"><head><title>A page for one regression test</title><meta name="viewport" content="width=device-width">${head}</head><body><main><h1>Heading of the page</h1><p>Some ordinary text so that the page is not empty at all.</p>${body}</main></body></html>`;

test('page audit: fixture verdicts', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const [clean, sloppy] = await Promise.all([script('page-audit.mjs', base['clean-site']), script('page-audit.mjs', base['sloppy-site'])]);
  assert.deepEqual(['V1', 'V2', 'V3', 'V4'].map((v) => clean.vetos[v]), Array(4).fill('pass'));
  for (const g of ['A1', 'A2', 'A3', 'S1', 'S2', 'S3', 'S4', 'R1', 'R2', 'R4', 'As1', 'AI2', 'AI3']) assert.equal(clean.gates[g], 'pass', g);
  assert.equal(clean.checks['aislop/placeholder-text'], null);
  // Local pages are not sent to the W3C validator without consent.
  assert.equal(clean.gates.H1, 'inconclusive');
  assert.equal(sloppy.gates.AI2, 'fail');
  assert.equal(sloppy.gates.AI3, 'fail');
  assert.ok(sloppy.review['aislop/placeholder-text'].candidates.length);
});

test('page audit: an empty app shell fails V1, its fallback is neither sitemap nor 404', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const url = await site(() => ({ body: `<!doctype html><title>App</title><div id="root"></div><script>const state = ${JSON.stringify('x'.repeat(200))};</script>` }));
  const r = await script('page-audit.mjs', url);
  assert.equal(r.vetos.V1, 'fail');
  assert.equal(r.gates.S5, 'fail');
  assert.equal(r.gates.R2, 'fail');
  assert.equal(r.gates.As1, 'fail');
});

test('page audit: bot protection is not a site failure', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const r = await script('page-audit.mjs', await site(() => ({ status: 403, body: 'Just a moment', headers: { 'cf-mitigated': 'challenge' } })));
  assert.equal(r.vetos.V1, 'inconclusive');
  assert.deepEqual(r.gates, {});
});

test('page audit: dead controls are found, working ones are not', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const body = `<button id="dead">Get started</button><button id="live">Open menu</button><a href="#">Pricing</a><a href="#nowhere">Jump</a><a href="#here">Fine</a><p id="here">Target</p>
    <button popovertarget="p">Popover</button><div id="p" popover>Hi</div><form><input name="email"><button>Send</button></form>
    <script>document.getElementById('live').addEventListener('click', () => {});</script>`;
  const r = await script('page-audit.mjs', await site((p) => (p === '/' ? { body: page(body) } : null)));
  const found = r.review['aislop/dead-controls'].candidates.map((c) => `${c.kind}: ${c.text}`).sort();
  assert.deepEqual(found, ['button without an action: Get started', 'form without a submit target: Send', 'link to a missing section: Jump', 'link without a target: Pricing']);
});

test('page audit: focus is judged by what changes on screen', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const [bare, ring, elsewhere] = await Promise.all([
    script('page-audit.mjs', await site((p) => (p === '/' ? { body: page('<a href="/a">Link without focus style</a>', '<style>a:focus{outline:none}</style>') } : null))),
    script('page-audit.mjs', await site((p) => (p === '/' ? { body: page('<a href="/a">Link with its own focus style</a>', '<style>a{outline:none}a:focus{box-shadow:0 0 0 3px #00f}</style>') } : null))),
    script('page-audit.mjs', await site((p) => (p === '/' ? { body: page('<input type="search" aria-label="Search"><p><a href="/a">Marked by a neighbour</a><b> x</b></p>', '<style>a:focus,input:focus{outline:none}a:focus+b{background:#00f}</style>') } : null))),
  ]);
  assert.equal(elsewhere.checks['robustness/focus-visibility'], null);
  assert.equal(bare.checks['robustness/focus-visibility'], 'HIGH');
  assert.equal(ring.checks['robustness/focus-visibility'], null);
});

test('W3C validator: an outage is inconclusive, an error message fails H1', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const down = await site(() => ({ status: 307, body: '', headers: { location: 'https://status.invalid/' } }));
  const up = await site(() => ({ type: 'application/json', body: JSON.stringify({ messages: [{ type: 'error', message: 'Stray end tag “div”.', lastLine: 3 }] }) }));
  const audit = async (nu) => JSON.parse((await run(process.execPath, [join(scripts, 'page-audit.mjs'), base['clean-site']], { env: { ...process.env, VIBE2PROD_NU_URL: nu }, timeout: 120000, maxBuffer: 32 * 1024 * 1024 })).stdout);
  const [a, b] = await Promise.all([audit(down), audit(up)]);
  assert.equal(a.gates.H1, 'inconclusive');
  assert.equal(b.gates.H1, 'fail');
});

test('responsive: overflow-x hidden on the body does not hide sideways panning on phones', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const wide = '<div style="position:relative"><div style="position:absolute;left:0;top:0;width:900px;height:20px;background:#eee"></div></div>';
  const [onBody, onWrapper] = await Promise.all([
    script('responsive.mjs', await site(() => ({ body: page(wide, '<style>body{overflow-x:hidden}</style>') }))),
    script('responsive.mjs', await site(() => ({ body: page(`<div style="overflow:hidden">${wide}<p>x</p></div>`) }))),
  ]);
  assert.equal(onBody.gates.Resp1, 'fail');
  assert.equal(onWrapper.gates.Resp1, 'pass');
});

test('secret scan: a key in a lazily loaded chunk fails V5, and URLs lose their query values', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const key = ['sk_', 'live_', '51HqLyjWDarjtT1zdp7dc'].join('');
  const url = await site((p) => ({
    '/': { body: page('<script type="module" src="/main.js?token=CANARY"></script>') },
    '/main.js': { type: 'text/javascript', body: 'document.onclick = () => import("./admin.js");' },
    '/admin.js': { type: 'text/javascript', body: `export const k = "${key}";` },
  })[p] ?? null);
  const { stdout } = await run(process.execPath, [join(scripts, 'secret-scan.mjs'), url], { timeout: 120000 });
  assert.equal(JSON.parse(stdout).v5, 'fail');
  assert.ok(!stdout.includes(key) && !stdout.includes('CANARY'));
});

test('secret scan: a missing build directory is no clean result, .env.example is no leak', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const dir = mkdtempSync(join(tmpdir(), 'v2p-build-'));
  writeFileSync(join(dir, '.env.example'), 'API_KEY=\n');
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets', 'a.js'), 'console.log(1)');
  const args = (d) => [base['clean-site'], '--mode', 'local', '--build-dir', d];
  const [missing, ok] = await Promise.all([script('secret-scan.mjs', ...args(join(dir, 'nope'))), script('secret-scan.mjs', ...args(dir))]);
  assert.equal(missing.v5, 'inconclusive');
  assert.equal(ok.v5, 'pass');
});

test('gates.mjs: run directory, open questions, journal and comparison', async () => {
  const project = mkdtempSync(join(tmpdir(), 'v2p-run-'));
  const make = (id, over = {}) => {
    const dir = join(project, '.vibe2prod', 'artifacts', id);
    mkdirSync(dir, { recursive: true });
    const put = (name, data) => writeFileSync(join(dir, `${name}.json`), JSON.stringify({ skill_version: VERSION, ...data }));
    put('run', { url: 'https://site.test/', mode: 'remote', parts: {} });
    put('page', { vetos: { V1: 'pass' }, gates: { S1: over.S1 ?? 'pass' }, checks: {}, review: { 'aislop/placeholder-text': { question: 'Unfinished?', candidates: [] } } });
    return dir;
  };
  const gates = async (dir) => JSON.parse((await run(process.execPath, [join(scripts, 'gates.mjs'), dir])).stdout);
  const first = make('20260101-000000', { S1: 'fail' });
  await assert.rejects(run(process.execPath, [join(scripts, 'gates.mjs'), first]), (err) => err.code === 2 && /placeholder-text: Unfinished/.test(err.stderr));
  const judge = (dir) => writeFileSync(join(dir, 'judgement.json'), JSON.stringify({ checks: { 'aislop/placeholder-text': null }, disputed: { S1: 'counted by hand' } }));
  judge(first);
  const a = await gates(first);
  assert.equal(a.twoprod.band, 'INCOMPLETE');
  assert.ok(a.twoprod.notes.some((n) => /S1 disputed.*result unchanged/.test(n)));
  assert.ok(a.twoprod.failed.includes('S1'));
  await gates(first); // recomputing replaces the journal line
  const second = make('20260102-000000');
  judge(second);
  // A link in place of a result file is replaced, never followed.
  writeFileSync(join(project, 'precious'), 'keep');
  symlinkSync(join(project, 'precious'), join(second, 'verdict.json'));
  const b = await gates(second);
  assert.deepEqual(b.previous.gates_fixed, ['S1']);
  assert.equal(readFileSync(join(project, 'precious'), 'utf8'), 'keep');
  assert.equal(readFileSync(join(project, '.vibe2prod', 'runs.jsonl'), 'utf8').trim().split('\n').length, 2);
});

test('audit.mjs: one command measures a static project and cleans up', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const project = mkdtempSync(join(tmpdir(), 'v2p-audit-'));
  cpSync(join(fixtures, 'clean-site'), join(project, 'dist'), { recursive: true });
  const { stdout } = await run(process.execPath, [join(scripts, 'audit.mjs'), '--serve-dir', join(project, 'dist'), '--project-root', project, '--out', join(project, 'run'), '--only', 'page,secrets,stack'], { timeout: 240000, maxBuffer: 32 * 1024 * 1024 });
  const summary = JSON.parse(stdout);
  assert.equal(summary.mode, 'local');
  assert.deepEqual(Object.values(summary.parts).filter((p) => !p.startsWith('ok')), []);
  await assert.rejects(fetch(summary.url));
  const { stdout: verdict } = await run(process.execPath, [join(scripts, 'gates.mjs'), join(project, 'run')]);
  assert.equal(JSON.parse(verdict).twoprod.band, 'INCOMPLETE'); // Lighthouse and responsive were left out
  // Another site must not be mixed into this run.
  await assert.rejects(run(process.execPath, [join(scripts, 'audit.mjs'), base['sloppy-site'], '--only', 'page', '--out', join(project, 'run')]), (err) => err.code === 2 && /belongs to another audit/.test(err.stderr));
});

test('audit.mjs refuses a port that already serves something', async () => {
  const url = await site(() => ({ body: 'foreign server' }));
  await assert.rejects(run(process.execPath, [join(scripts, 'audit.mjs'), '--serve', 'true', '--port', new URL(url).port]), (err) => err.code === 2 && /already in use/.test(err.stderr));
});

test('audit.mjs refuses to use a directory that is not a run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'v2p-foreign-'));
  writeFileSync(join(dir, 'page.json'), '{"mine": true}');
  writeFileSync(join(dir, 'run.json'), '{}');
  await assert.rejects(run(process.execPath, [join(scripts, 'audit.mjs'), 'http://127.0.0.1:9/', '--out', dir]), (err) => err.code === 2 && /not a vibe2prod run/.test(err.stderr));
  assert.equal(readFileSync(join(dir, 'page.json'), 'utf8'), '{"mine": true}');
});

test('page audit: resources that never load fail R4', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const r = await script('page-audit.mjs', await site((p) => (p === '/' ? { body: page('', '<script src="http://127.0.0.1:9/app.js"></script>') } : null)));
  assert.equal(r.gates.R4, 'fail');
  assert.match(r.evidence.R4[0].error, /ERR_/);
});

test('page audit: broken markup costs its own check, not the measurement', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const r = await script('page-audit.mjs', await site((p) => (p === '/' ? { body: page('<a href="#50%-off">Sale</a><a href="https://">Empty</a><p>Ready.</p>', '<meta property="og:image" content="https://%VITE_SITE_URL%/og.png">') } : null)));
  assert.equal(r.vetos.V1, 'pass');
  assert.equal(r.checks['assets/broken-links'], 'HIGH');
  assert.ok(r.evidence['aislop/hallucinated-meta'].some((m) => /not a valid address/.test(m)));
  assert.equal(r.gates.A1, 'pass');
});

test('page audit: web components count, and a page cannot replace the measuring helpers', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const body = `<!doctype html><html lang="en"><head><title>A page for one regression test</title><meta name="viewport" content="width=device-width"></head><body><my-app></my-app><script>
    try { globalThis.__v2p = { deepAll: () => [] }; } catch {}
    try { globalThis.__v2p.deepAll = () => []; } catch {}
    document.querySelector('my-app').attachShadow({ mode: 'open' }).innerHTML = '<main><h1>Rendered in a shadow root</h1><p>Lorem ipsum dolor sit amet, and enough words to count.</p><img src="https://placehold.co/10" alt="Chart"><button>Dead button</button></main>';</script></body></html>`;
  const r = await script('page-audit.mjs', await site((p) => (p === '/' ? { body } : null)));
  assert.equal(r.vetos.V1, 'pass');
  assert.equal(r.gates.AI3, 'fail');
  assert.ok(r.review['aislop/placeholder-text'].candidates.length);
  // Playwright's own listeners on window are not the page's.
  assert.match(r.review['aislop/dead-controls'].question, /no click or submit handler found/);
});

test('page audit: evidence carries no keys or query values', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const key = ['sk_', 'live_', '51HqLyjWDarjtT1zdp7dc'].join('');
  const url = await site((p) => (p === '/' ? { body: page('<a href="http://localhost:3000/cb?token=CANARY">Back</a>', `<script>console.error('failed: https://api.test/x?apikey=CANARY ${key}')</script>`) } : null));
  const { stdout } = await run(process.execPath, [join(scripts, 'page-audit.mjs'), url], { timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
  assert.equal(JSON.parse(stdout).gates.R1, 'fail');
  assert.ok(!stdout.includes('CANARY') && !stdout.includes(key));
});

test('page audit: images far down a smoothly scrolling page are loaded and judged', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const r = await script('page-audit.mjs', await site((p) => (p === '/' ? { body: page('<div style="height:20000px"></div><img src="/gone.png" loading="lazy" alt="Map" width="10" height="10">', '<style>html{scroll-behavior:smooth}</style>') } : null)));
  assert.equal(r.gates.R4, 'fail');
});

test('responsive: a closed menu made of transparent links has no tap targets', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const r = await script('responsive.mjs', await site(() => ({ body: page('<nav style="opacity:0;pointer-events:none"><a href="/a">A</a><a href="/b">B</a></nav>') })));
  assert.equal(r.gates.Resp2, 'pass');
});

test('secret scan: a repository served from its root is not blocked by .git, .env or node_modules', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const dir = mkdtempSync(join(tmpdir(), 'v2p-root-'));
  const key = ['sk_', 'live_', '51HqLyjWDarjtT1zdp7dc'].join('');
  mkdirSync(join(dir, '.git'));
  mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  writeFileSync(join(dir, '.env'), 'NAME=value\n');
  writeFileSync(join(dir, 'node_modules', 'x', 'key.js'), `"${key}"`);
  writeFileSync(join(dir, 'app.js'), 'console.log(1)');
  const args = [base['clean-site'], '--mode', 'local', '--build-dir', dir, '--project-root', dir, '--root-served'];
  const clean = await script('secret-scan.mjs', ...args);
  assert.equal(clean.v5, 'pass');
  assert.deepEqual(clean.checks['aislop/leaked-secrets'], ['MEDIUM']);
  writeFileSync(join(dir, 'app.js'), `const k = "${key}"`);
  assert.equal((await script('secret-scan.mjs', ...args)).v5, 'fail');
});

test('secret scan: thousands of images do not hide a bundle, and /client/ is not taken for a server build', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const dir = mkdtempSync(join(tmpdir(), 'v2p-many-'));
  mkdirSync(join(dir, 'client'));
  for (let i = 0; i < 5200; i++) writeFileSync(join(dir, `img-${i}.png`), '');
  writeFileSync(join(dir, 'zz.json'), JSON.stringify({ k: ['sk_', 'live_', '51HqLyjWDarjtT1zdp7dc'].join('') }));
  const r = await script('secret-scan.mjs', base['clean-site'], '--mode', 'local', '--build-dir', dir);
  rmSync(dir, { recursive: true, force: true });
  assert.equal(r.v5, 'fail');
});

test('secret scan: lazy chunks are followed after a redirect', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const key = ['sk_', 'live_', '51HqLyjWDarjtT1zdp7dc'].join('');
  const target = await site((p) => ({
    '/': { body: page('<script type="module" src="/main.js"></script>') },
    '/main.js': { type: 'text/javascript', body: 'document.onclick = () => import("./admin.js");' },
    '/admin.js': { status: 302, headers: { location: '/dist/admin.js' } },
    '/dist/admin.js': { type: 'text/javascript', body: 'import("./child.js")' },
    '/dist/child.js': { type: 'text/javascript', body: `export const k = "${key}";` },
  })[p] ?? null);
  const r = await script('secret-scan.mjs', await site(() => ({ status: 301, headers: { location: target } })));
  assert.equal(r.v5, 'fail');
});

test('audit.mjs: interrupting it stops the project server, even one that ignores SIGTERM', async (t) => {
  if (!available || process.platform === 'win32') return t.skip('needs the script runtime and POSIX signals');
  const project = mkdtempSync(join(tmpdir(), 'v2p-stop-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  mkdirSync(join(project, 'dist'));
  writeFileSync(join(project, 'server.mjs'), `import { createServer } from 'node:http'; process.on('SIGTERM', () => {}); createServer((q, r) => r.end('<title>x</title>')).listen(${port});`);
  const child = spawn(process.execPath, [join(scripts, 'audit.mjs'), '--serve', 'node server.mjs', '--port', String(port), '--project-root', project], { stdio: ['ignore', 'ignore', 'pipe'] });
  await new Promise((r) => child.stderr.on('data', (d) => { if (/three runs/.test(d)) r(); }));
  const exited = new Promise((r) => child.on('exit', r));
  child.kill('SIGTERM');
  await exited;
  await assert.rejects(fetch(`http://localhost:${port}/`));
});

test('browser: during a live audit nothing private is opened, neither by redirect nor by the page', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const hits = [];
  const inner = await site((p) => { hits.push(p); return { body: 'internal' }; });
  await guardNetwork('https://8.8.8.8/');
  const browser = await launchChromium();
  try {
    const { page: tab } = await newPage(browser);
    assert.match((await visit(tab, inner)).blocked, /private/);
    await tab.setContent(`<img src="${inner}pixel">`);
    await tab.waitForTimeout(300);
    assert.deepEqual(hits, []);
  } finally {
    await browser.close();
    await guardNetwork('http://localhost/');
  }
});

test('audit.mjs tells apart addresses that differ only in a query value', async (t) => {
  if (!available) return t.skip('script runtime not available');
  const out = join(mkdtempSync(join(tmpdir(), 'v2p-query-')), 'run');
  const audit = (q) => run(process.execPath, [join(scripts, 'audit.mjs'), `${base['clean-site']}?page=${q}`, '--mode', 'remote', '--only', 'secrets', '--out', out], { timeout: 120000 });
  await audit('one');
  assert.ok(!readFileSync(join(out, 'run.json'), 'utf8').includes('page=one'));
  await assert.rejects(audit('two'), (err) => err.code === 2 && /belongs to another audit/.test(err.stderr));
});
