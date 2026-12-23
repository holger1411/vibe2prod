// Reads installed versions out of the four common lockfiles. Pure functions, no I/O.
// Each parser returns [{ name, version, dev, top?, resolved?, link?, deps? }]. `deps` are names,
// used to tell development packages apart where the lockfile does not say (Yarn, Bun, pnpm 9).

export const SEMVER = /^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/;
const NAME = /^(?:@[\w.~-]+\/)?[\w.~-]+$/;
const valid = (list) => list.filter((p) => NAME.test(p.name) && (p.link || SEMVER.test(p.version)));

export function parsePackageLock(text) {
  const lock = JSON.parse(text);
  if (lock.packages) {
    return valid(Object.entries(lock.packages).filter(([path, p]) => path.includes('node_modules/') && (p.version || p.link))
      .map(([path, p]) => ({
        name: p.name ?? path.slice(path.lastIndexOf('node_modules/') + 13), version: p.version, dev: !!p.dev,
        top: path.startsWith('node_modules/') && path.lastIndexOf('node_modules/') === 0, ...(p.link && { link: true }), ...(p.resolved && { resolved: p.resolved }),
      })));
  }
  const out = [];
  const walk = (deps, top) => { for (const [name, p] of Object.entries(deps ?? {})) { out.push({ name, version: p.version ?? '', dev: !!p.dev, top, ...(p.resolved && { resolved: p.resolved }) }); walk(p.dependencies, false); } };
  walk(lock.dependencies, true);
  return valid(out);
}

// pnpm lists packages under `packages:` and, since version 9, their dependencies under `snapshots:`.
export function parsePnpmLock(text) {
  const found = new Map();
  let section = null; let current = null; let inDeps = false;
  for (const line of text.split('\n')) {
    if (/^\S/.test(line)) { section = line.match(/^(packages|snapshots):/)?.[1] ?? null; current = null; continue; }
    if (!section) continue;
    const head = line.match(/^ {2}'?\/?((?:@[^/\s'"]+\/)?[^@/\s'"]+)[@/]([^:\s'"(_]+)[^:\n]*'?:/);
    if (head) {
      const id = `${head[1]}@${head[2]}`;
      current = found.get(id) ?? { name: head[1], version: head[2], dev: undefined, deps: [] };
      if (section === 'packages') found.set(id, current);
      inDeps = false;
      continue;
    }
    if (!current) continue;
    const tarball = line.match(/^ {4,6}(?:resolution:.*\b)?tarball:\s*['"]?([^\s'",}]+)/)?.[1];
    if (tarball) { current.resolved = tarball; continue; }
    const field = line.match(/^ {4}(\w+):\s*(\S*)/);
    if (field) { inDeps = /^(dependencies|optionalDependencies)$/.test(field[1]); if (field[1] === 'dev') current.dev = field[2] === 'true'; continue; }
    const dep = inDeps && line.match(/^ {6}'?((?:@[^/\s'"]+\/)?[^\s'":]+)'?:/);
    if (dep) current.deps.push(dep[1]);
  }
  return valid([...found.values()]);
}

export function parseYarnLock(text) {
  const out = [];
  for (const block of text.split(/\n(?=\S)/)) {
    const head = block.match(/^"?((?:@[^/\s"]+\/)?[^@\s"]+)@(?:npm:((?:@[^/\s"]+\/)?[^@\s"]+)@)?/);
    const version = block.match(/^\s+version:?\s+"?([^"\s]+)"?/m);
    if (!head || !version || /^"?[^"\n]*@(workspace|link|file|portal):/.test(block)) continue;
    const deps = [...block.matchAll(/^ {2}(?:dependencies|optionalDependencies):\n((?: {4}.*(?:\n|$))+)/gm)].flatMap((m) => [...m[1].matchAll(/^ {4}"?((?:@[^/\s"]+\/)?[^\s":]+)"?:?\s/gm)].map((d) => d[1]));
    const archive = block.match(/__archiveUrl=([^"&\s]+)/)?.[1];
    const resolved = block.match(/^\s+resolved\s+"([^"]+)"/m)?.[1] ?? (archive && decodeURIComponent(archive));
    out.push({ name: head[2] ?? head[1], version: version[1], dev: undefined, deps, ...(resolved && { resolved }) });
  }
  return valid(out);
}

export function parseBunLock(text) {
  const section = text.split(/"packages"\s*:\s*{/)[1] ?? '';
  return valid([...section.matchAll(/^\s*"[^"]+"\s*:\s*\[\s*"([^"]+)"(.*)$/gm)].map((m) => {
    const at = m[1].lastIndexOf('@');
    const deps = [...m[2].matchAll(/"(?:dependencies|optionalDependencies)":\s*({[^{}]*})/g)].flatMap((d) => { try { return Object.keys(JSON.parse(d[1])); } catch { return []; } });
    const resolved = m[2].match(/^\s*,\s*"(https?:[^"]+)"/)?.[1];
    return { name: m[1].slice(0, at), version: m[1].slice(at + 1), dev: undefined, deps, ...(resolved && { resolved }) };
  }));
}

export const LOCKFILES = { 'package-lock.json': parsePackageLock, 'npm-shrinkwrap.json': parsePackageLock, 'pnpm-lock.yaml': parsePnpmLock, 'yarn.lock': parseYarnLock, 'bun.lock': parseBunLock };

// A package counts as development-only when nothing the project ships leads to it.
export function markDev(packages, productionRoots) {
  if (packages.every((p) => p.dev !== undefined)) return packages;
  const deps = new Map();
  for (const p of packages) deps.set(p.name, [...(deps.get(p.name) ?? []), ...(p.deps ?? [])]);
  const shipped = new Set();
  const queue = [...productionRoots];
  while (queue.length) { const name = queue.pop(); if (!shipped.has(name)) { shipped.add(name); queue.push(...(deps.get(name) ?? [])); } }
  return packages.map((p) => ({ ...p, dev: p.dev ?? !shipped.has(p.name) }));
}

// Only packages from the public registry may be looked up there.
export const fromPublicRegistry = (p) => !p.link && (!p.resolved || /^https:\/\/registry\.(npmjs\.org|yarnpkg\.com)\//.test(p.resolved));

// What package.json asks for: { key, name, range }, or null for anything that is not a registry
// package (git, file, workspace …). `npm:` aliases are resolved to the real package.
export function parseSpec(key, spec) {
  const alias = String(spec).match(/^npm:((?:@[^/\s]+\/)?[^@\s]+)(?:@(.+))?$/);
  if (alias) return { key, name: alias[1], range: alias[2] ?? '*' };
  if (/^[a-z+]+:/i.test(spec) || /^[\w-]+\/[\w.-]+(#|$)/.test(spec) || !NAME.test(key)) return null;
  return { key, name: key, range: String(spec) };
}

export const lowestInRange = (range) => {
  const m = String(range).match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? `${m[1]}.${m[2] ?? 0}.${m[3] ?? 0}` : null;
};
