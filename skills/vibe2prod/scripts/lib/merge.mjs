// Combines the result files of one run with the agent's judgements into the measurements object
// that scoring.mjs expects. Pure functions, no I/O.
//
// A part is { gates, vetos, checks, categories, review, evidence }:
//   checks   "<category>/<check>" → null | severity | "inconclusive"
//   review   "<category>/<check>" → { question, candidates }: the script found something only a
//            reader can decide; judgement.json must hold null or a severity for each of these keys
import { CHECKS, GATES, GATE_LABELS, LOCAL_DEFERRED, LOCAL_DEFERRED_CHECKS, MeasurementError, METHOD_A, SEVERITY_ORDER, VETOS } from './scoring.mjs';

export const PARTS = ['lighthouse', 'page', 'responsive', 'secrets', 'stack'];

// The secret scan's `review` is a list of stand-in values, not a set of questions.
export function pendingReview(parts) {
  return Object.assign({}, ...Object.values(parts).map((p) => (Array.isArray(p?.review) ? {} : p?.review ?? {})));
}

export function mergeParts(mode, parts, judgement = {}) {
  const pending = pendingReview(parts);
  const decisions = judgement.checks ?? {};
  const open = Object.keys(pending).filter((key) => !(key in decisions));
  if (open.length) {
    const list = open.map((key) => `  ${key}: ${pending[key].question}`).join('\n');
    throw new MeasurementError(`judgement.json has no decision for:\n${list}`);
  }
  const extra = Object.keys(decisions).filter((key) => !(key in pending));
  if (extra.length) throw new MeasurementError(`judgement.json decides checks that are not up for judgement: ${extra.join(', ')}`);

  const all = Object.values(parts).filter(Boolean);
  const pick = (field) => Object.assign({}, ...all.map((p) => p[field] ?? {}));
  const checks = { ...pick('checks'), ...decisions };
  const measured = pick('gates');
  const vetos = pick('vetos');

  // AI1 is the same question as the placeholder-text check.
  const text = checks['aislop/placeholder-text'];
  measured.AI1 = text === undefined || text === 'inconclusive' ? 'inconclusive' : text === null ? 'pass' : 'fail';

  const m = {
    mode,
    vetos: Object.fromEntries(VETOS.map((id) => [id, vetos[id] ?? 'inconclusive'])),
    gates: Object.fromEntries(GATES.filter((id) => mode === 'remote' || !LOCAL_DEFERRED.includes(id)).map((id) => [id, measured[id] ?? 'inconclusive'])),
    categories: {},
  };
  const categories = pick('categories');
  for (const cat of METHOD_A) m.categories[cat] = categories[cat] ?? { lighthouse: null };
  for (const [cat, ids] of Object.entries(CHECKS)) {
    if (cat === 'stack' && (mode === 'remote' || parts.stack?.skipped)) { m.categories.stack = null; continue; }
    const pkgs = cat === 'stack' ? Object.keys(checks).filter((k) => k.startsWith('stack/pkg:')).map((k) => k.slice(6)) : [];
    m.categories[cat] = Object.fromEntries([...ids, ...pkgs].map((id) => [id, checks[`${cat}/${id}`] === undefined ? 'inconclusive' : checks[`${cat}/${id}`]]));
  }
  return m;
}

// Everything the report has to list, worst first: failed vetos, failed gates, then scored checks.
export function buildFindings(m, verdict, parts, judgement = {}) {
  const evidence = Object.assign({}, ...Object.values(parts).map((p) => p?.evidence ?? {}));
  const review = pendingReview(parts);
  const points = Object.fromEntries(verdict.readiness.deductions.map((d) => [d.check, d]));
  const out = [];
  for (const id of [...verdict.twoprod.vetos_failed, ...verdict.twoprod.failed]) {
    out.push({ id, kind: VETOS.includes(id) ? 'veto' : 'gate', title: GATE_LABELS[id], evidence: evidence[id] ?? (id === 'AI1' ? judgement.notes?.['aislop/placeholder-text'] ?? review['aislop/placeholder-text']?.candidates : null) ?? null });
  }
  const scored = [];
  for (const [cat, checks] of Object.entries(m.categories)) {
    if (!checks || METHOD_A.includes(cat)) continue;
    for (const [id, value] of Object.entries(checks)) {
      const key = `${cat}/${id}`;
      const severity = Array.isArray(value) ? SEVERITY_ORDER.find((s) => value.includes(s)) : value;
      if (!SEVERITY_ORDER.includes(severity)) continue;
      const deferred = m.mode === 'local' && (LOCAL_DEFERRED_CHECKS[cat] ?? []).includes(id);
      if (deferred) continue;
      scored.push({ id: key, kind: 'check', severity, points: points[key]?.points ?? null, evidence: judgement.notes?.[key] ?? evidence[key] ?? review[key]?.candidates ?? null });
    }
  }
  scored.sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || (b.points ?? 0) - (a.points ?? 0));
  const audits = verdict.readiness.deductions.filter((d) => d.severity === null)
    .map((d) => ({ id: d.check, kind: 'lighthouse', title: d.title, points: d.points, evidence: d.evidence ?? null }));
  return [...out, ...scored, ...audits];
}
