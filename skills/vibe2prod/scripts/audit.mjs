#!/usr/bin/env node
// Runs every measurement of an audit with one command and cleans up after itself.
//
//   node audit.mjs <url>                                             live URL
//   node audit.mjs --serve-dir dist --project-root .                 static build output
//   node audit.mjs --serve "npm start" --port 3000 --project-root .  project with its own server
//
// Options:
//   --out <run-dir>      default: .vibe2prod/artifacts/<run-id>/ under the project root or here
//   --build-dir <dir>    build output to scan for secrets (repeatable; default: --serve-dir, else
//                        whichever of .next, .output, .svelte-kit, dist, build, out exists)
//   --base /repo/        the site lives under a sub-path (detected for --serve-dir)
//   --only <a,b>         repeat single parts into --out: lighthouse, page, responsive, secrets, stack
//   --w3c yes|no         send the HTML to validator.w3.org (default: yes for live URLs, no locally)
//   --root-served        the project root itself is what gets deployed (no build step)
//   --agents             add the report-only Cat 11 agent-readiness pass
//
// Takes two to five minutes. Prints a short JSON summary: what ran, which gates failed so far, and
// which questions judgement.json has to answer before gates.mjs can compute the verdict.

import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, requireUrl, usageError, writeOwn } from './lib/cli.mjs';
import { guardNetwork, redactUrl, request } from './lib/http.mjs';
import { newRunDir } from './lib/journal.mjs';
import { PARTS, pendingReview } from './lib/merge.mjs';
import { descendants, killTree } from './lib/processes.mjs';
import { sanitize } from './lib/redact.mjs';
import { LOCAL_DEFERRED } from './lib/scoring.mjs';
import { detectBase, normalizeBase, serveDirectory } from './lib/static-server.mjs';
import { VERSION } from './lib/version.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FILES = { lighthouse: 'lighthouse.mjs', page: 'page-audit.mjs', responsive: 'responsive.mjs', secrets: 'secret-scan.mjs', stack: 'stack.mjs' };
const log = (text) => console.error(`[vibe2prod] ${text}`);

const opts = parseArgs(process.argv.slice(2), {
  values: ['--out', '--serve', '--serve-dir', '--port', '--project-root', '--only', '--w3c', '--mode', '--base'], multi: ['--build-dir'], flags: ['--agents', '--root-served'],
});
if ([opts._[0], opts.serve, opts['serve-dir']].filter(Boolean).length !== 1) usageError('give exactly one of: <url>, --serve-dir <dir>, --serve "<command>" --port <port>');
if (opts.serve && !opts.port) usageError('--serve needs --port');
if (opts.w3c && !['yes', 'no'].includes(opts.w3c)) usageError('--w3c must be yes or no');
if (opts.mode && !['remote', 'local'].includes(opts.mode)) usageError('--mode must be remote or local');
if (opts['serve-dir'] && !existsSync(opts['serve-dir'])) usageError(`--serve-dir: ${opts['serve-dir']} does not exist. Run the production build first.`);

let stopServer = async () => {};
const running = new Set();
const groups = [];
let stopping = null;
const cleanup = () => { stopping ??= Promise.all([stopServer(), ...[...running].map((child) => killTree(child.pid))]); return stopping; };
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, async () => { await cleanup(); process.exit(130); });
// Last resort when the runner itself crashes.
process.on('exit', () => { if (!stopping) for (const pid of groups) { try { process.kill(-pid, 'SIGTERM'); } catch {} } });

async function startServer() {
  if (opts['serve-dir']) {
    const dir = resolve(opts['serve-dir']);
    const base = opts.base ? normalizeBase(opts.base) : detectBase(dir);
    if (base !== '/') log(`the site is built for the sub-path ${base}`);
    const server = await serveDirectory(dir, Number(opts.port ?? 0), base);
    stopServer = async () => server.close();
    return server.url;
  }
  const url = `http://localhost:${opts.port}${opts.base ? normalizeBase(opts.base) : '/'}`;
  // Something already listening there would be audited instead of this project.
  if (!(await request(url, { timeout: 2000 })).error) usageError(`port ${opts.port} is already in use. Stop that server or choose another port.`);
  const child = spawn(opts.serve, { shell: true, cwd: opts['project-root'] ?? process.cwd(), detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  if (process.platform !== 'win32') groups.push(child.pid);
  let output = '';
  let exited = false;
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { output = (output + d).slice(-4000); });
  child.on('exit', () => { exited = true; });
  let family = [];
  stopServer = async () => {
    await killTree(child.pid, family);
    if (!(await request(url, { timeout: 1000 })).error) log(`something still answers on port ${opts.port}: the project's server did not stop. Stop it by hand.`);
  };
  for (let i = 0; i < 60; i++) {
    if (!(await request(url, { timeout: 2000 })).error) { family = descendants(child.pid); return url; }
    if (exited) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  await cleanup();
  console.error(`the server did not answer on port ${opts.port} within 30 seconds. Last output:\n${output}`);
  process.exit(1);
}

function runPart(name, args) {
  const started = Date.now();
  return new Promise((done) => {
    let late = false;
    const child = execFile(process.execPath, [join(here, FILES[name]), ...args], { env: { ...process.env, VIBE2PROD_TARGET: target }, maxBuffer: 64 * 1024 * 1024 }, (err, _out, stderr) => {
      clearTimeout(timer);
      running.delete(child);
      const seconds = Math.round((Date.now() - started) / 1000);
      log(`${name}: ${err ? 'not measured' : 'done'} (${seconds} s)`);
      done(err ? { error: (late ? 'timed out' : stderr.trim() || err.message).slice(0, 1200), tooling: err.code === 3, seconds } : { seconds });
    });
    running.add(child);
    const timer = setTimeout(() => { late = true; killTree(child.pid); }, name === 'lighthouse' ? 600000 : 300000);
  });
}

const url = opts._[0] ? requireUrl(opts._[0], 'the URL must start with http:// or https://') : await startServer();
const mode = opts.mode ?? (await guardNetwork(url) ? 'remote' : 'local');
const local = mode === 'local';
const root = opts['project-root'] ? resolve(opts['project-root']) : null;
const out = opts.out ? resolve(opts.out) : newRunDir(root ?? process.cwd());
// What this run measures. A part repeated later has to match, or two sites would share one verdict.
// Query values are not stored, only a fingerprint that tells ?page=1 from ?page=2.
const fingerprint = new URL(url).search ? ` #${createHash('sha256').update(url).digest('hex').slice(0, 12)}` : '';
const target = sanitize(opts._[0] ? redactUrl(url) + fingerprint : [root, opts['serve-dir'] ? resolve(opts['serve-dir']) : opts.serve, mode].filter(Boolean).join(' | '));
const metaFile = join(out, 'run.json');
const readRun = () => { try { const r = JSON.parse(readFileSync(metaFile, 'utf8')); return typeof r.target === 'string' && r.skill_version && r.parts ? r : null; } catch { return null; } };
const before = readRun();
const refuse = async (message) => { await cleanup(); usageError(message); };
const selected = opts.only ? opts.only.split(',') : PARTS;
const unknown = selected.filter((p) => !PARTS.includes(p));
if (unknown.length) await refuse(`--only: unknown part ${unknown.join(', ')}. Parts: ${PARTS.join(', ')}`);
if (opts.only && !opts.out) await refuse('--only repeats parts of an existing run and needs --out <run-dir>');
if (!before && existsSync(out) && readdirSync(out).length) await refuse(`${out} is not empty and not a vibe2prod run. Choose another --out directory.`);
if (opts.only && before && (before.target !== target || before.mode !== mode || before.skill_version !== VERSION)) await refuse(`${out} belongs to another audit (${before.target}, ${before.mode}, vibe2prod ${before.skill_version}). Start a new run instead.`);
mkdirSync(out, { recursive: true });

const wanted = selected.filter((p) => p !== 'stack' || (local && root));

let builds = [...opts['build-dir'], ...(opts['serve-dir'] ? [opts['serve-dir']] : [])];
if (local && root && !builds.length && !opts['root-served']) {
  builds = ['.next', '.output', '.svelte-kit', 'dist', 'build', 'out'].map((d) => join(root, d)).filter((d) => existsSync(d));
  if (!builds.length) await refuse('no build output found under the project root. Name it with --build-dir, or use --root-served if the project has no build step.');
}
const buildDirs = builds.flatMap((d) => ['--build-dir', d]);
const common = [url, '--out', out];
const args = {
  lighthouse: [...common, '--mode', mode, ...(opts.agents ? ['--agents'] : [])],
  page: [...common, '--mode', mode, ...(opts.w3c ? ['--w3c', opts.w3c] : []), ...(opts.agents ? ['--agents'] : [])],
  responsive: common,
  secrets: [...common, '--mode', mode, ...(local ? buildDirs : []), ...(local && root ? ['--project-root', root] : []), ...(opts['root-served'] ? ['--root-served'] : [])],
  stack: ['--project-root', root, '--out', out],
};

// A part that fails now must not leave an older result behind, nor answers to questions about it.
const outdated = opts.only ? wanted : PARTS;
for (const p of outdated) rmSync(join(out, `${p}.json`), { force: true });
if (outdated.includes('page')) rmSync(join(out, 'judgement.json'), { force: true });
const results = {};
// Lighthouse runs alone: anything else on the machine would distort its timings.
if (wanted.includes('lighthouse')) { log('lighthouse: three runs, about one to three minutes'); results.lighthouse = await runPart('lighthouse', args.lighthouse); }
const rest = wanted.filter((p) => p !== 'lighthouse');
await Promise.all(rest.map(async (p) => { results[p] = await runPart(p, args[p]); }));
await cleanup();

if (local && !root && !results.stack) results.stack = { error: 'no --project-root given' };
writeOwn(metaFile, `${JSON.stringify(sanitize({ target, url: redactUrl(url), mode, skill_version: VERSION, date: new Date().toISOString(), parts: { ...(opts.only && before?.parts), ...results } }), null, 2)}\n`);

const parts = Object.fromEntries(PARTS.map((p) => [p, existsSync(join(out, `${p}.json`)) ? JSON.parse(readFileSync(join(out, `${p}.json`), 'utf8')) : null]));
const gates = Object.assign({}, ...Object.values(parts).flatMap((p) => [p?.vetos ?? {}, p?.gates ?? {}]));
if (local) for (const id of LOCAL_DEFERRED) delete gates[id];
console.log(JSON.stringify(sanitize({
  run: out, url: redactUrl(url), mode,
  parts: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.error ? `not measured: ${v.error}` : `ok, ${v.seconds} s`])),
  failed_so_far: Object.keys(gates).filter((g) => gates[g] === 'fail'),
  not_measured: Object.keys(gates).filter((g) => gates[g] === 'inconclusive').map((g) => ({ gate: g, reason: parts.page?.evidence?.[g] ?? parts.secrets?.evidence?.[g] ?? null })),
  judge: pendingReview(parts),
  next: `Write ${join(out, 'judgement.json')} as {"checks": {"<key>": null | "HIGH" | "MEDIUM" | "LOW"}, "notes": {"<key>": "<why>"}} with one entry per key under "judge", then run: node ${join(here, 'gates.mjs')} ${out}`,
}), null, 2));
process.exit(0);
