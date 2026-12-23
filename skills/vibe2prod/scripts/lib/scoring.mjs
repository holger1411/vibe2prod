// 2Prod verdict and Readiness Score, computed from a measurements object.
// Pure functions, no I/O. references/scoring.md is the specification; this file implements it.

export const VETOS = ['V1', 'V2', 'V3', 'V4', 'V5'];

export const GATES = [
  'P1', 'P2', 'P3', 'P4',
  'A1', 'A2', 'A3',
  'S1', 'S2', 'S3', 'S4', 'S5', 'S6',
  'H1',
  'Sec1', 'Sec2', 'Sec3',
  'R1', 'R2', 'R3', 'R4',
  'As1',
  'Resp1', 'Resp2',
  'AI1', 'AI2', 'AI3',
];

export const GATE_LABELS = {
  V1: 'site loads and renders', V2: 'HTTPS without mixed content', V3: '<title> present', V4: 'viewport allows zoom', V5: 'no leaked secrets',
  P1: 'performance score', P2: 'LCP', P3: 'CLS', P4: 'TBT',
  A1: 'critical accessibility violations', A2: 'serious accessibility violations', A3: '<html lang>',
  S1: 'title length', S2: 'meta description length', S3: 'Open Graph tags', S4: 'canonical link', S5: 'sitemap and robots.txt', S6: 'HTML size',
  H1: 'HTML validity', Sec1: 'HSTS', Sec2: 'nosniff', Sec3: 'Referrer-Policy',
  R1: 'console errors', R2: '404 status', R3: 'compression', R4: 'broken sub-resources', As1: 'favicon',
  Resp1: 'horizontal overflow', Resp2: 'tap-target size',
  AI1: 'placeholder text', AI2: 'placeholder URLs', AI3: 'placeholder images',
};

// Hosting-layer headers a localhost prod server cannot serve.
export const LOCAL_DEFERRED = ['Sec1', 'Sec2', 'Sec3', 'R3'];
export const LOCAL_DEFERRED_CHECKS = {
  security: ['https-redirect', 'hsts', 'csp', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy'],
  robustness: ['compression', 'caching-headers'],
};

// A visitor hits these at once, so no percentage can make up for them. R2 counts in remote mode
// only: local preview servers answer unknown paths with the app shell whatever the host will do.
export const GREEN_REQUIRED = ['Resp1', 'A1', 'R2', 'R4', 'AI1'];

// Below this share of measured gates there is no verdict, only a list of what is known.
export const MIN_COVERAGE = 0.9;

export const BANDS = [
  { min: 95, band: 'READY', color: '🟢' },
  { min: 85, band: 'Light Green', color: '🟢' },
  { min: 70, band: 'NOT YET', color: '🟡' },
  { min: 50, band: 'NEEDS WORK', color: '🟠' },
  { min: -Infinity, band: 'BLOCKED', color: '🔴' },
];

export const WEIGHTS = {
  performance: 17,
  accessibility: 17,
  responsiveness: 17,
  security: 12,
  seo: 12,
  aislop: 8,
  robustness: 7,
  assets: 5,
  html: 3,
  stack: 2,
};

export const METHOD_A = ['performance', 'accessibility', 'seo'];

// Fixed Method-B check lists.
export const CHECKS = {
  responsiveness: [
    'horizontal-overflow', 'tap-target-aa', 'tap-target-aaa',
    'body-font-size', 'input-font-size', 'viewport-zoom-lock', 'media-query-coverage',
    'img-dimensions', 'srcset-effectiveness', 'safe-area-inset', 'content-clipping',
  ],
  security: [
    'https-redirect', 'hsts', 'csp', 'x-frame-options', 'x-content-type-options',
    'referrer-policy', 'permissions-policy', 'cookie-flags', 'mixed-content', 'public-source-maps',
  ],
  aislop: [
    'placeholder-text', 'placeholder-urls', 'dead-controls', 'fake-navigation', 'placeholder-images',
    'fake-social-proof', 'alt-text-quality', 'hallucinated-meta', 'builder-leftovers',
    'duplicate-sections', 'leaked-secrets',
  ],
  robustness: [
    'console-errors', 'compression', 'caching-headers', 'reduced-motion',
    'viewport-meta', 'custom-404', 'noscript', 'focus-visibility', 'form-autocomplete',
    'paste-blocking', 'transition-all', 'color-scheme', 'centered-text', 'justified-text',
    'text-zoom', 'focus-obscured', 'reading-order', 'link-names',
  ],
  assets: [
    'image-formats', 'responsive-images', 'broken-links', 'font-loading', 'favicon',
    'apple-touch-icon', 'manifest', 'theme-color', 'fake-bold-italic', 'font-sprawl',
  ],
  html: ['html-errors', 'css-messages', 'html-warnings', 'semantic-structure'],
  // plus one `pkg:<name>` per watched package
  stack: ['node-runtime', 'vulnerabilities', 'dependency-integrity'],
};

const SEVERITY_FACTOR = { CRITICAL: 1, HIGH: 1, MEDIUM: 0.5, LOW: 0.25 };
export const SEVERITY_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

// The Readiness Score describes quality. Whether the site may ship is 2Prod's call alone, so no
// label here says so.
export const SCORE_BANDS = [
  { min: 90, emoji: '🟢', label: 'Polished' },
  { min: 75, emoji: '🟡', label: 'Solid, with rough edges' },
  { min: 50, emoji: '🟠', label: 'Functional, needs work' },
  { min: -Infinity, emoji: '🔴', label: 'Rough' },
];

export class MeasurementError extends Error {}

const round1 = (n) => Math.round(n * 10) / 10;

function gateState(value, id) {
  if (value === true || value === 'pass') return 'pass';
  if (value === false || value === 'fail') return 'fail';
  if (value === 'inconclusive') return 'inconclusive';
  throw new MeasurementError(`${id}: expected pass, fail or inconclusive, got ${JSON.stringify(value)}`);
}

// A check result is null / "pass" / [] for a pass, a severity, or a list of severities.
export function worstSeverity(value, id) {
  if (value === null || value === 'pass' || value === undefined) return null;
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0) return null;
  for (const s of list) {
    if (!(s in SEVERITY_FACTOR)) throw new MeasurementError(`${id}: unknown severity ${JSON.stringify(s)}`);
  }
  return SEVERITY_ORDER.find((s) => list.includes(s));
}

// A gate that contradicts the number it is derived from means someone edited one of them.
function checkConsistency(m) {
  const score = m.categories?.performance?.lighthouse;
  const p1 = m.gates?.P1;
  if (typeof score === 'number' && (p1 === 'pass' || p1 === 'fail') && (p1 === 'pass') !== (score >= 0.8)) {
    throw new MeasurementError(`P1 is "${p1}" but the Lighthouse performance score is ${score} (threshold 0.80)`);
  }
}

export function computeTwoProd(m) {
  const local = m.mode === 'local';
  const vetos = m.vetos ?? {};
  const gates = m.gates ?? {};

  const missing = [
    ...VETOS.filter((id) => !(id in vetos)),
    ...GATES.filter((id) => !(id in gates) && !(local && LOCAL_DEFERRED.includes(id))),
  ];
  if (missing.length) throw new MeasurementError(`missing gate results: ${missing.join(', ')}`);
  const unknown = Object.keys(gates).filter((id) => !GATES.includes(id));
  if (unknown.length) throw new MeasurementError(`unknown gate IDs: ${unknown.join(', ')}`);

  const vetoStates = Object.fromEntries(VETOS.map((id) => [id, gateState(vetos[id], id)]));
  const vetosFailed = VETOS.filter((id) => vetoStates[id] === 'fail');
  const vetosInconclusive = VETOS.filter((id) => vetoStates[id] === 'inconclusive');

  const deferred = local ? [...LOCAL_DEFERRED] : [];
  const applicable = GATES.filter((id) => !deferred.includes(id));
  const states = Object.fromEntries(applicable.map((id) => [id, gateState(gates[id], id)]));
  const by = (state) => applicable.filter((id) => states[id] === state);
  const failed = by('fail');
  const gatesInconclusive = by('inconclusive');
  const inconclusive = [...vetosInconclusive, ...gatesInconclusive];
  const passed = by('pass').length;
  const denominator = passed + failed.length;

  const notes = [];
  const localNote = 'Local 2Prod (code-only): verify Sec1–Sec3, R3 (compression) + HTTPS against the deployed URL before relying on a READY verdict.';
  const result = { band: null, color: null, pct: null, passed, denominator, failed, deferred, inconclusive, vetos_failed: vetosFailed, notes };

  if (vetosFailed.length) {
    notes.push(`veto failed: ${vetosFailed.map((id) => `${id} (${GATE_LABELS[id]})`).join(', ')}`);
    return { ...result, band: 'BLOCKED', color: '🔴' };
  }
  if (denominator / applicable.length < MIN_COVERAGE) {
    notes.push(`only ${denominator} of ${applicable.length} gates could be measured, which is too few for a verdict. Not measured: ${inconclusive.join(', ')}`);
    return { ...result, band: 'INCOMPLETE', color: '⚪' };
  }

  const pct = round1((passed / denominator) * 100);
  let { band, color } = BANDS.find((b) => pct >= b.min);
  const caps = [];
  for (const id of GREEN_REQUIRED) {
    if (id === 'R2' && local) continue;
    if (states[id] !== 'pass') caps.push(`${id} ${GATE_LABELS[id]}${states[id] === 'inconclusive' ? ' (not measured)' : ''}`);
  }
  for (const id of vetosInconclusive) caps.push(`veto ${id} ${GATE_LABELS[id]} (not measured, verdict provisional)`);
  const stack = m.categories?.stack;
  for (const id of ['vulnerabilities', 'dependency-integrity']) {
    if (local && stack && worstSeverity(stack[id] === 'inconclusive' ? null : stack[id], id) === 'CRITICAL') caps.push(`critical finding in ${id}`);
  }
  if (color === '🟢' && caps.length) {
    ({ band, color } = BANDS.find((b) => b.band === 'NOT YET'));
    notes.push(`capped at NOT YET: ${caps.join('; ')}`);
  }
  if (inconclusive.length) notes.push(`audit confidence: reduced (not measured: ${inconclusive.join(', ')})`);
  if (local) notes.push(localNote);

  return { ...result, band, color, pct };
}

export function computeReadiness(m) {
  const cats = m.categories ?? {};
  const local = m.mode === 'local';
  const stackSkipped = cats.stack === null || cats.stack === undefined;
  const warnings = [];
  const raw = [];

  for (const [cat, weight] of Object.entries(WEIGHTS)) {
    if (cat === 'stack' && stackSkipped) continue;
    const input = cats[cat];

    if (METHOD_A.includes(cat)) {
      const score = input?.lighthouse;
      if (score === null || score === undefined) {
        warnings.push(`${cat}: no Lighthouse score, left out of the Readiness Score`);
        continue;
      }
      if (typeof score !== 'number' || score < 0 || score > 1) throw new MeasurementError(`${cat}.lighthouse must be a number between 0 and 1`);
      const failing = (input.audits ?? []).map((a) => ({ check: `${cat}/${a.id}`, title: a.title, severity: null, evidence: a.evidence ?? null, raw: a.share * weight }));
      raw.push({ cat, cap: weight, score: score * weight, deductions: failing });
      continue;
    }

    if (!input || typeof input !== 'object') throw new MeasurementError(`missing category: ${cat}`);
    const ids = cat === 'stack' ? [...CHECKS.stack, ...Object.keys(input).filter((k) => k.startsWith('pkg:'))] : CHECKS[cat];
    const missing = ids.filter((id) => !(id in input));
    if (missing.length) throw new MeasurementError(`${cat}: missing checks: ${missing.join(', ')}`);
    const unknown = Object.keys(input).filter((k) => !ids.includes(k));
    if (unknown.length) throw new MeasurementError(`${cat}: unknown checks: ${unknown.join(', ')}`);

    // Unmeasured and deferred checks give up their share of the weight instead of passing or failing.
    const value = weight / ids.length;
    const deferred = local ? LOCAL_DEFERRED_CHECKS[cat] ?? [] : [];
    const skipped = ids.filter((id) => deferred.includes(id) || input[id] === 'inconclusive');
    const unmeasured = skipped.filter((id) => !deferred.includes(id));
    if (unmeasured.length) warnings.push(`${cat}: not measured: ${unmeasured.join(', ')}`);
    const measured = ids.filter((id) => !skipped.includes(id));
    if (!measured.length) continue;
    const deductions = [];
    for (const id of measured) {
      const severity = worstSeverity(input[id], `${cat}/${id}`);
      if (severity) deductions.push({ check: `${cat}/${id}`, severity, raw: value * SEVERITY_FACTOR[severity] });
    }
    const cap = value * measured.length;
    raw.push({ cat, cap, score: Math.max(0, cap - deductions.reduce((a, d) => a + d.raw, 0)), deductions });
  }

  const available = raw.reduce((a, r) => a + r.cap, 0);
  const possible = 100 - (stackSkipped ? WEIGHTS.stack : 0);
  const base = { stack_skipped: stackSkipped, warnings };
  if (available < possible * 0.6) {
    return { total: null, band: 'not enough measured', emoji: '⚪', categories: {}, caps: {}, deductions: [], ...base };
  }

  // Whatever was measured is spread back over 100 points.
  const scale = 100 / available;
  const total = Math.round(raw.reduce((a, r) => a + r.score, 0) * scale);
  const band = SCORE_BANDS.find((b) => total >= b.min);
  return {
    total,
    band: band.label,
    emoji: band.emoji,
    categories: Object.fromEntries(raw.map((r) => [r.cat, round1(r.score * scale)])),
    caps: Object.fromEntries(raw.map((r) => [r.cat, round1(r.cap * scale)])),
    deductions: raw.flatMap((r) => r.deductions)
      .map(({ raw: points, ...d }) => ({ ...d, points: round1(points * scale) }))
      .sort((a, b) => b.points - a.points),
    ...base,
  };
}

export function compute(m) {
  if (m.mode !== 'remote' && m.mode !== 'local') throw new MeasurementError('mode must be "remote" or "local"');
  checkConsistency(m);
  return { twoprod: computeTwoProd(m), readiness: computeReadiness(m) };
}
