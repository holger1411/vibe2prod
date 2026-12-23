#!/usr/bin/env node
// Cat 10 Stack Freshness, local mode only: live lookups, never model knowledge.
//
//   node stack.mjs --project-root <dir> [--out <run-dir>]
//
// Sends package names and versions to registry.npmjs.org, api.npmjs.org and api.osv.dev. Packages
// from other registries (see .npmrc) are left out. A lookup that fails is "inconclusive".

import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { emit, parseArgs, usageError } from './lib/cli.mjs';
import { getJson, pool } from './lib/http.mjs';
import { fromPublicRegistry, LOCKFILES, lowestInRange, markDev, parseSpec, SEMVER } from './lib/lockfile.mjs';
import { runMain } from './lib/runtime.mjs';
import { advisorySeverity, fixedVersion, gapSeverity, integritySeverity, isWatched, nodeSupported } from './lib/stack-rules.mjs';
import { SEVERITY_ORDER } from './lib/scoring.mjs';

// Regular files only: a cloned project could link its .nvmrc to anything on this machine.
const read = (path) => {
  const st = lstatSync(path, { throwIfNoEntry: false });
  return st?.isFile() && st.size < 100 * 1024 * 1024 ? readFileSync(path, 'utf8') : null;
};

runMain(async () => {
  const opts = parseArgs(process.argv.slice(2), { values: ['--project-root', '--out'] });
  const root = opts['project-root'];
  if (!root) usageError('usage: node stack.mjs --project-root <dir> [--out <run-dir>]');
  const manifestText = read(join(root, 'package.json'));
  if (!manifestText) {
    emit({ part: 'stack', skipped: true, checks: {}, evidence: {}, notes: ['no package.json: Stack Freshness does not apply and is not scored'] }, opts.out, 'stack');
    return;
  }
  const manifest = JSON.parse(manifestText);
  const checks = {}; const evidence = {}; const notes = [];

  // Exact versions from the lockfile
  const lockName = Object.keys(LOCKFILES).find((n) => existsSync(join(root, n)));
  const direct = { ...manifest.devDependencies, ...manifest.optionalDependencies, ...manifest.dependencies };
  const specs = Object.entries(direct).map(([key, spec]) => parseSpec(key, spec)).filter(Boolean);
  const shipped = specs.filter((s) => s.key in { ...manifest.dependencies, ...manifest.optionalDependencies }).map((s) => s.name);
  const installed = lockName ? markDev(LOCKFILES[lockName](read(join(root, lockName)) ?? ''), shipped) : [];
  if (!lockName) notes.push('no readable lockfile: only direct dependencies at the lowest allowed version were checked');

  // Packages that do not come from the public registry are nobody else's business.
  const npmrc = read(join(root, '.npmrc')) ?? '';
  const privateScopes = [...npmrc.matchAll(/^(@[^:\s]+):registry\s*=\s*(\S+)/gm)].filter((m) => !/registry\.npmjs\.org/.test(m[2])).map((m) => m[1]);
  const privateDefault = /^registry\s*=\s*(?!https?:\/\/registry\.npmjs\.org)\S+/m.test(npmrc);
  const isPublic = (name) => !privateDefault && !privateScopes.includes(name.split('/')[0]);
  // A workspace package is linked into node_modules from the project itself.
  const isLinked = (key) => { try { return !realpathSync(join(root, 'node_modules', key)).includes('node_modules'); } catch { return false; } };
  const entriesOf = (name) => installed.filter((p) => p.name === name);
  const wanted = specs.filter((s) => isPublic(s.name) && !isLinked(s.key) && !entriesOf(s.name).some((p) => !fromPublicRegistry(p)));
  const versionOf = ({ key, name, range }) => {
    try { const v = JSON.parse(readFileSync(join(root, 'node_modules', key, 'package.json'), 'utf8')).version; if (SEMVER.test(v)) return v; } catch {}
    const hits = entriesOf(name);
    return (hits.find((p) => p.top) ?? hits[0])?.version ?? lowestInRange(range);
  };

  // Freshness and integrity of direct dependencies
  const packages = await pool(wanted, 8, async (spec) => {
    const { name } = spec;
    const res = await getJson(`https://registry.npmjs.org/${encodeURIComponent(name)}`, { timeout: 30000 });
    const version = versionOf(spec);
    if (res.status === 404) return { name, version, exists: false, installed: entriesOf(name).length > 0 };
    if (!res.json) return { name, version, error: res.error ?? `HTTP ${res.status}` };
    const latest = res.json['dist-tags']?.latest;
    const createdDaysAgo = (Date.now() - Date.parse(res.json.time?.created)) / 86400000;
    let weeklyDownloads = null;
    if (createdDaysAgo < 30) weeklyDownloads = (await getJson(`https://api.npmjs.org/downloads/point/last-week/${name}`)).json?.downloads ?? null;
    return { name, version, exists: true, latest, deprecated: res.json.versions?.[version]?.deprecated ?? null, released: res.json.time?.[version]?.slice(0, 10) ?? null, createdDaysAgo: Math.round(createdDaysAgo), weeklyDownloads };
  });
  for (const p of packages.filter((x) => isWatched(x.name))) {
    const key = `stack/pkg:${p.name}`;
    checks[key] = p.error || !p.latest || !p.version ? (p.exists === false ? null : 'inconclusive') : gapSeverity(p.version, p.latest, p.deprecated);
    if (checks[key] && checks[key] !== 'inconclusive') evidence[key] = { installed: p.version, latest: p.latest, released: p.released, deprecated: p.deprecated };
  }
  const suspicious = packages.filter((p) => p.exists !== undefined).map((p) => ({ ...p, severity: integritySeverity(p) })).filter((p) => p.severity);
  const hidden = packages.filter((p) => p.exists === false && p.name.startsWith('@'));
  if (hidden.length) notes.push(`not on the public npm registry, so private or missing: ${hidden.map((p) => p.name).join(', ')}`);
  const failedLookups = packages.filter((p) => p.error);
  checks['stack/dependency-integrity'] = suspicious.length ? suspicious.map((p) => p.severity) : failedLookups.length ? 'inconclusive' : null;
  if (suspicious.length) evidence['stack/dependency-integrity'] = suspicious.map((p) => ({ package: p.name, version: p.version, exists: p.exists, created_days_ago: p.createdDaysAgo ?? null, weekly_downloads: p.weeklyDownloads ?? null }));

  // Known vulnerabilities for every lockfile entry
  const seen = new Map();
  for (const p of installed.length ? installed : wanted.map((s) => ({ name: s.name, version: versionOf(s), dev: !shipped.includes(s.name) }))) {
    if (!p.version || !isPublic(p.name) || !fromPublicRegistry(p)) continue;
    const id = `${p.name}@${p.version}`;
    seen.set(id, { ...p, dev: p.dev && (seen.get(id)?.dev ?? true) });
  }
  const list = [...seen.values()];
  const hits = [];
  let osvFailed = false;
  for (let i = 0; i < list.length; i += 1000) {
    const batch = list.slice(i, i + 1000);
    const res = await getJson('https://api.osv.dev/v1/querybatch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries: batch.map((p) => ({ package: { name: p.name, ecosystem: 'npm' }, version: p.version })) }), timeout: 60000 });
    if (!Array.isArray(res.json?.results)) { osvFailed = true; break; }
    res.json.results.forEach((r, j) => { for (const v of r.vulns ?? []) hits.push({ id: v.id, ...batch[j] }); if (r.next_page_token) notes.push(`more advisories exist for ${batch[j].name} than were read`); });
  }
  const ids = [...new Set(hits.map((h) => h.id))].slice(0, 200);
  const details = new Map((await pool(ids, 8, (id) => getJson(`https://api.osv.dev/v1/vulns/${id}`))).map((r, i) => [ids[i], r.json]));
  const advisories = hits.filter((h) => details.get(h.id) && !details.get(h.id).withdrawn).map((h) => ({
    id: h.id, package: h.name, installed: h.version, dev: h.dev, severity: advisorySeverity(details.get(h.id), h.dev),
    fixed_in: fixedVersion(details.get(h.id), h.name, h.version), summary: details.get(h.id).summary?.slice(0, 160) ?? null, malicious: h.id.startsWith('MAL-'),
  })).map((a) => (a.malicious ? { ...a, severity: 'CRITICAL' } : a))
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
  const unread = ids.some((id) => !details.get(id));
  checks['stack/vulnerabilities'] = advisories.length ? [...new Set(advisories.map((a) => a.severity))] : osvFailed || unread ? 'inconclusive' : null;
  if (advisories.length) evidence['stack/vulnerabilities'] = { count: advisories.length, worst: advisories.slice(0, 10) };
  if (osvFailed || unread) notes.push('vulnerability check incomplete: OSV.dev did not answer. This is not "no known vulnerabilities".');

  // Node runtime
  const constraint = read(join(root, '.nvmrc'))?.trim() || read(join(root, '.node-version'))?.trim() || manifest.engines?.node || null;
  const major = constraint ? Number(lowestInRange(constraint)?.split('.')[0]) : null;
  if (!major) checks['stack/node-runtime'] = null;
  else {
    const schedule = await getJson('https://raw.githubusercontent.com/nodejs/Release/main/schedule.json');
    checks['stack/node-runtime'] = !schedule.json ? 'inconclusive' : nodeSupported(major, schedule.json) ? null : 'HIGH';
    if (checks['stack/node-runtime'] === 'HIGH') evidence['stack/node-runtime'] = { node: major, end_of_life: schedule.json[`v${major}`]?.end ?? null };
  }

  emit({ part: 'stack', checks, evidence, notes, lockfile: lockName ?? null, checked: { direct: wanted.length, lockfile_entries: list.length }, packages: packages.filter((p) => isWatched(p.name)), advisories }, opts.out, 'stack');
});
