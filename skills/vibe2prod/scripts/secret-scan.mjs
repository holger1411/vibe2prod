#!/usr/bin/env node
// Cat 8.5 leaked-secret scan: decides veto V5.
//
//   node secret-scan.mjs <url>                                    # live URL
//   node secret-scan.mjs <url> --mode local --build-dir dist --project-root .
//   (add --root-served when the local server serves the project root without a build step)
//
// Prints one JSON object; with --out <run-dir> also writes <run-dir>/secrets.json. Secret values
// are never printed, only the pattern name, where it was found and the character offset; query
// strings are reduced to parameter names. Exit 3 = browser missing or blocked (→ INCONCLUSIVE).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { newPage, visit } from './lib/browser.mjs';
import { emit, parseArgs, requireUrl } from './lib/cli.mjs';
import { guardNetwork, pool, redactUrl, request } from './lib/http.mjs';
import { launchChromium, runMain } from './lib/runtime.mjs';
import {
  AI_ENDPOINTS, chunkRefs, EXPOSED_FILE_PATHS, findPublicSecretNames, inlineSourceMap, isEnvFile, looksLikeExposedFile,
  resolveSourceMap, scanText, sourceMapUrl, sourcesOf,
} from './lib/secrets.mjs';

const SOURCE_EXT = /\.(m?[jt]sx?|cjs|vue|svelte|astro)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.output', '.nuxt', '.svelte-kit', '.vibe2prod', 'coverage']);
const BUILD_TEXT = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.htm', '.json', '.map', '.txt', '.xml', '.webmanifest']);
const MAX_ENTRIES = 300000;
const MAX_TEXT_FILES = 20000;
const MAX_TEXT_BYTES = 20 * 1024 * 1024;
const MAX_CHUNKS = 150;

// Whatever stops the walk early is reported: an incomplete scan is never a clean result. Symbolic
// links are skipped; a link into the same tree is scanned at its target.
function* walk(dir, { skip = () => false, problems = [], left = { n: MAX_ENTRIES } } = {}) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch (err) { problems.push(`could not read ${dir}: ${err.code}`); return; }
  for (const entry of entries) {
    if (left.n-- <= 0) { if (left.n === -1) problems.push(`more than ${MAX_ENTRIES} files: the rest was not scanned`); return; }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { if (!skip(entry.name)) yield* walk(path, { skip, problems, left }); } else if (entry.isFile()) yield { path, name: entry.name };
  }
}

// Server bundles hold secrets legitimately. Narrow a build directory to what browsers can fetch.
function clientDir(dir) {
  const candidates = {
    '.next': ['static'], '.output': ['public'], '.svelte-kit': ['output/client'],
  }[basename(dir)] ?? (existsSync(join(dir, 'server')) && existsSync(join(dir, 'client')) ? ['client'] : []);
  const hit = candidates.map((c) => join(dir, c)).find((p) => existsSync(p));
  return hit ?? dir;
}

async function main() {
  const usage = 'usage: node secret-scan.mjs <url> [--out <run-dir>] [--mode remote|local] [--build-dir <dir>]... [--project-root <dir>] [--root-served]';
  const opts = parseArgs(process.argv.slice(2), { values: ['--out', '--mode', '--project-root'], multi: ['--build-dir'], flags: ['--root-served'] });
  const url = requireUrl(opts._[0], usage);
  const buildDirs = opts['build-dir'];
  const root = opts['project-root'];
  const local = opts.mode ? opts.mode === 'local' : buildDirs.length > 0 || !!root;

  const problems = [];
  const secrets = []; const informational = []; const review = []; const googleKeys = []; const publicMaps = [];
  const exposed = []; const publicNames = [];
  const sources = [];
  const aiRequests = [];
  let landed = url;
  await guardNetwork(url);

  const browser = await launchChromium();
  try {
    const { page } = await newPage(browser);
    const scripts = [];
    page.on('response', (res) => {
      if (res.request().resourceType() !== 'script' || (res.status() >= 300 && res.status() < 400)) return;
      const sourcemap = res.headers().sourcemap ?? res.headers()['x-sourcemap'] ?? null;
      scripts.push(res.text().then((body) => ({ url: res.url(), body, sourcemap }), async () => {
        const again = await request(res.url());
        if (again.error) problems.push(`could not read ${redactUrl(res.url())}: ${again.error}`);
        return again.error ? null : { url: res.url(), body: again.body, sourcemap };
      }));
    });
    page.on('request', (req) => {
      if (AI_ENDPOINTS.test(req.url())) aiRequests.push(`${req.url()} ${JSON.stringify(req.headers())}`);
    });
    try {
      const visited = await visit(page, url);
      if (visited.blocked) throw new Error(visited.blocked);
      landed = visited.landed;
      if (visited.status >= 400) problems.push(`the page answered HTTP ${visited.status}`);
      await page.waitForTimeout(1000);
      sources.push({ source: redactUrl(url), text: await page.content() });
    } catch (err) {
      problems.push(`page load failed: ${err.message.split('\n')[0].replace(/https?:\/\/\S+/g, redactUrl)}`);
    }

    const loaded = (await Promise.all(scripts)).filter(Boolean);
    const seen = new Set(loaded.map((s) => s.url));
    let queue = loaded;
    let chunksLeft = false;
    while (queue.length) {
      const refs = [];
      for (const s of queue) {
        sources.push({ source: redactUrl(s.url), text: s.body });
        const embedded = inlineSourceMap(s.body);
        if (embedded) sources.push({ source: `${redactUrl(s.url)} (embedded source map)`, text: embedded });
        const ref = s.sourcemap ?? sourceMapUrl(s.body, s.url);
        const mapUrl = ref ? resolveSourceMap(ref, s.url, landed) : null;
        if (mapUrl) {
          const res = await request(mapUrl);
          if (res.status === 200) {
            try {
              const text = sourcesOf(JSON.parse(res.body));
              publicMaps.push(redactUrl(mapUrl));
              if (text) sources.push({ source: redactUrl(mapUrl), text });
            } catch {}
          }
        }
        for (const r of chunkRefs(s.body, s.url, landed)) {
          if (seen.has(r)) continue;
          if (seen.size >= loaded.length + MAX_CHUNKS) { chunksLeft = true; continue; }
          seen.add(r); refs.push(r);
        }
      }
      const fetched = await pool(refs, 8, (r) => request(r));
      for (const [i, res] of fetched.entries()) if (res.error) problems.push(`could not read ${redactUrl(refs[i])}: ${res.error}`);
      queue = fetched.map((res, i) => ({ url: res.url, body: res.body, sourcemap: null, ok: res.status === 200 && /javascript/.test(res.headers.get('content-type') ?? '') })).filter((s) => s.ok);
    }
    if (chunksLeft) problems.push(`more than ${MAX_CHUNKS} lazily loaded scripts: the rest was not scanned`);
  } finally {
    await browser.close();
  }

  let rootEnv = false;
  if (local) {
    for (const given of buildDirs) {
      if (!existsSync(given)) { problems.push(`build directory not found: ${given}`); continue; }
      // The project root is deployed as it is. Hosts and the audit's own server refuse dotfiles, so
      // .git is no leak here and an .env file is a risk (MEDIUM), not a proven exposure.
      const asRoot = opts['root-served'] && root && resolve(given) === resolve(root);
      const skip = asRoot ? (name) => name === 'node_modules' || (name.startsWith('.') && name !== '.well-known') : undefined;
      let texts = 0;
      for (const f of walk(asRoot ? given : clientDir(given), { skip, problems })) {
        if (isEnvFile(f.name)) { if (asRoot) rootEnv = true; else exposed.push(f.path); continue; }
        if (f.name === 'HEAD' && basename(dirname(f.path)) === '.git') { exposed.push(dirname(f.path)); continue; }
        if (!BUILD_TEXT.has(extname(f.name))) continue;
        if (++texts > MAX_TEXT_FILES) { problems.push(`more than ${MAX_TEXT_FILES} text files in ${given}: the rest was not scanned`); break; }
        try {
          if (statSync(f.path).size > MAX_TEXT_BYTES) { problems.push(`${f.path} is too large to scan`); continue; }
          const text = readFileSync(f.path, 'utf8');
          sources.push({ source: f.path, text: f.name.endsWith('.map') ? safeSources(text) : text });
        } catch (err) { problems.push(`could not read ${f.path}: ${err.code ?? err.message}`); }
      }
    }
  } else if (sources.length) {
    for (const path of EXPOSED_FILE_PATHS) {
      const target = new URL(path, landed).href;
      let res = await request(target);
      if (res.error) res = await request(target);
      if (res.error) problems.push(`could not probe ${path}: ${res.error}`);
      else if (res.status === 200 && looksLikeExposedFile(path, res.body)) exposed.push(target);
    }
  }

  if (root) {
    for (const name of readdirSync(root)) {
      if (!isEnvFile(name)) continue;
      if (opts['root-served']) rootEnv = true;
      try { publicNames.push(...findPublicSecretNames(readFileSync(join(root, name), 'utf8'), name)); } catch {}
    }
    for (const f of walk(root, { skip: (name) => SKIP_DIRS.has(name) })) {
      if (!SOURCE_EXT.test(f.name)) continue;
      try { publicNames.push(...findPublicSecretNames(readFileSync(f.path, 'utf8'), relative(root, f.path))); } catch {}
    }
  }

  for (const { source, text } of sources) {
    const found = scanText(text, source);
    secrets.push(...found.secrets); informational.push(...found.informational); review.push(...found.review);
    for (const k of found.googleKeys) {
      const toAi = aiRequests.some((r) => r.includes(k._value));
      googleKeys.push({ pattern: k.pattern, source: k.source, offset: k.offset, severity: toAi ? 'HIGH' : 'MEDIUM', sent_to_ai_endpoint: toAi });
    }
  }

  // A secret that was found is a fact even when part of the scan failed; a clean result needs a complete scan.
  const v5 = secrets.length || exposed.length ? 'fail' : problems.length ? 'inconclusive' : 'pass';
  const severities = [
    ...(v5 === 'fail' ? ['CRITICAL'] : []), ...(publicNames.length ? ['HIGH'] : []), ...(rootEnv ? ['MEDIUM'] : []), ...googleKeys.map((k) => k.severity),
  ];
  const evidence = {};
  if (v5 === 'fail') evidence.V5 = { secrets: secrets.slice(0, 10), exposed_files: exposed };
  if (v5 === 'inconclusive') evidence.V5 = { problems };
  if (severities.length) evidence['aislop/leaked-secrets'] = { secrets: secrets.length, exposed_files: exposed, public_secret_names: publicNames.slice(0, 10), google_keys: googleKeys.slice(0, 5), root_env_file: rootEnv };
  if (publicMaps.length) evidence['security/public-source-maps'] = publicMaps.slice(0, 5);

  emit({
    part: 'secrets', url: redactUrl(url), mode: local ? 'local' : 'remote', v5,
    vetos: { V5: v5 },
    checks: {
      'aislop/leaked-secrets': severities.length ? severities : v5 === 'inconclusive' ? 'inconclusive' : null,
      'security/public-source-maps': publicMaps.length ? 'LOW' : sources.length ? null : 'inconclusive',
    },
    evidence, problems,
    secrets, exposed_files: exposed, public_secret_names: publicNames, root_env_file: rootEnv,
    informational, review, google_keys: googleKeys, public_source_maps: publicMaps,
    scanned: { sources: sources.length, bytes: sources.reduce((n, s) => n + s.text.length, 0) },
  }, opts.out, 'secrets');
}

function safeSources(text) {
  try { return sourcesOf(JSON.parse(text)); } catch { return text; }
}

runMain(main);
