// Classification rules for Cat 10. Pure functions. Specification: references/cat-10-stack-freshness.md.

export const WATCHED = [
  'next', 'nuxt', /^@remix-run\//, 'react-router', '@sveltejs/kit', 'astro', 'gatsby', '@solidjs/start', '@builder.io/qwik', '@builder.io/qwik-city',
  'react', 'react-dom', 'vue', 'svelte', 'solid-js', 'preact', '@angular/core',
  'tailwindcss', 'styled-components', '@emotion/react', '@stitches/react', '@chakra-ui/react', '@mantine/core', '@radix-ui/themes',
  'vite', 'webpack', '@rspack/core', 'esbuild', 'turbopack', 'parcel', 'typescript',
];
export const isWatched = (name) => WATCHED.some((w) => (typeof w === 'string' ? w === name : w.test(name)));

export function gapSeverity(installed, latest, deprecated) {
  if (deprecated) return 'CRITICAL';
  const [a, b] = [installed, latest].map((v) => v.split(/[.-]/).slice(0, 2).map(Number));
  if (b[0] - a[0] >= 2) return 'HIGH';
  if (b[0] - a[0] === 1) return a[0] === 0 ? 'LOW' : 'MEDIUM';
  return b[0] === a[0] && b[1] > a[1] ? 'LOW' : null;
}

// Supported = released and not past its end, on a line that is or will become LTS. Even lines are
// Current for six months before their LTS date; that is not a defect.
export function nodeSupported(major, schedule, today = new Date().toISOString().slice(0, 10)) {
  const line = schedule[`v${major}`];
  return !!line?.lts && line.start <= today && today < line.end;
}

const ADVISORY = { CRITICAL: 'CRITICAL', HIGH: 'HIGH', MODERATE: 'MEDIUM', MEDIUM: 'MEDIUM', LOW: 'LOW' };
export function advisorySeverity(vuln, dev) {
  const severity = ADVISORY[String(vuln.database_specific?.severity ?? '').toUpperCase()] ?? 'MEDIUM';
  return dev ? 'LOW' : severity;
}

const compare = (a, b) => { const [x, y] = [a, b].map((v) => v.split(/[.-]/).map((n) => Number(n) || 0)); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };
export function fixedVersion(vuln, name, installed) {
  const fixes = (vuln.affected ?? []).filter((a) => a.package?.name === name).flatMap((a) => a.ranges ?? []).flatMap((r) => r.events ?? []).map((e) => e.fixed).filter(Boolean);
  return fixes.filter((f) => compare(f, installed) > 0).sort(compare)[0] ?? null;
}

// npm answers 404 for private packages too. Scoped names are therefore only worth a question unless
// the lockfile has them (then they evidently exist somewhere).
export function integritySeverity({ name = '', exists, installed = false, version, createdDaysAgo, weeklyDownloads }) {
  if (version === '0.0.1-security') return 'CRITICAL';
  if (!exists) return !name.startsWith('@') ? 'CRITICAL' : installed ? null : 'MEDIUM';
  return createdDaysAgo < 30 && weeklyDownloads !== null && weeklyDownloads < 1000 ? 'HIGH' : null;
}
