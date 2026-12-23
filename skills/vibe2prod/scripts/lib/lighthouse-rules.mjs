// Gate thresholds and score attribution for lighthouse.mjs. Pure functions.

// For an odd number of runs.
export const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export const THRESHOLDS = {
  P1: { ok: (m) => m.score >= 0.8, show: (m) => `performance score ${Math.round(m.score * 100)}, needs ≥ 80` },
  P2: { ok: (m) => m.lcp <= 4000, show: (m) => `LCP ${(m.lcp / 1000).toFixed(1)} s, needs ≤ 4.0 s (good: ≤ 2.5 s)` },
  P3: { ok: (m) => m.cls <= 0.25, show: (m) => `CLS ${m.cls.toFixed(3)}, needs ≤ 0.25 (good: ≤ 0.1)` },
  P4: { ok: (m) => m.tbt <= 600, show: (m) => `TBT ${Math.round(m.tbt)} ms, needs ≤ 600 ms (good: ≤ 200 ms)` },
};

export function judgePerformance(medians) {
  const gates = {};
  const evidence = {};
  for (const [id, t] of Object.entries(THRESHOLDS)) {
    gates[id] = medians === null ? 'inconclusive' : t.ok(medians) ? 'pass' : 'fail';
    if (gates[id] === 'fail') evidence[id] = t.show(medians);
  }
  return { gates, evidence };
}

// Share of the category each failing audit costs. Lighthouse scores accessibility and SEO as a
// weighted average of their audits, so this is exact, not an estimate.
export function scoreShares(category, audits) {
  const scored = category.auditRefs.filter((r) => r.weight > 0 && typeof audits[r.id]?.score === 'number');
  const total = scored.reduce((n, r) => n + r.weight, 0);
  return scored.filter((r) => audits[r.id].score < 1)
    .map((r) => {
      const a = audits[r.id];
      const where = (a.details?.items ?? []).slice(0, 3).map((i) => i.node?.snippet ?? i.source?.snippet ?? i.url ?? i.href).filter((x) => typeof x === 'string').map((x) => x.slice(0, 200));
      return { id: r.id, title: a.title, share: (r.weight * (1 - a.score)) / total, evidence: a.explanation ?? (where.length ? where : a.displayValue ?? null) };
    });
}
