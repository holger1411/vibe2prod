// Small shared helpers for the command-line scripts.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sanitize } from './redact.mjs';
import { VERSION } from './version.mjs';

// spec: { flags: ['--x'], values: ['--out'], multi: ['--build-dir'] }. Unknown options are errors,
// so a mistyped flag never silently changes what was measured.
export function parseArgs(argv, spec = {}) {
  const opts = { _: [] };
  for (const f of spec.multi ?? []) opts[f.slice(2)] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { opts._.push(a); continue; }
    if (spec.flags?.includes(a)) { opts[a.slice(2)] = true; continue; }
    const isValue = spec.values?.includes(a);
    if (!isValue && !spec.multi?.includes(a)) usageError(`unknown option ${a}`);
    const v = argv[++i];
    if (v === undefined) usageError(`${a} needs a value`);
    if (isValue) opts[a.slice(2)] = v; else opts[a.slice(2)].push(v);
  }
  return opts;
}

export function usageError(message) {
  console.error(message);
  process.exit(2);
}

export function requireUrl(url, usage) {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch {}
  usageError(usage);
}

// Replaces a file without ever writing through a link that sits in its place.
export function writeOwn(path, data) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, data, { flag: 'wx' });
  renameSync(temp, path);
}

// Writes <out>/<name>.json when --out was given and prints the same object to stdout, both without
// secrets and query values.
export function emit(result, out, name) {
  const text = JSON.stringify(sanitize({ skill_version: VERSION, ...(process.env.VIBE2PROD_TARGET && { target: process.env.VIBE2PROD_TARGET }), ...result }), null, 2);
  if (out) {
    mkdirSync(out, { recursive: true });
    writeOwn(join(out, `${name}.json`), `${text}\n`);
  }
  console.log(text);
}
