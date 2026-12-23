// Turns the per-breakpoint facts into gates, checks and evidence. Pure functions, no I/O.
// Specification: references/cat-09-responsiveness.md.

export function zoomLocked(content) {
  if (!content) return false;
  if (/user-scalable\s*=\s*(no|0)\b/i.test(content)) return true;
  const m = content.match(/maximum-scale\s*=\s*([\d.]+)/i);
  return !!m && parseFloat(m[1]) <= 1;
}

// How many responsive images pick a different file on a phone than on a laptop.
export function srcsetDifferentiation(xs = [], xl = []) {
  const large = new Map(xl.map((i) => [i.key, i.src]));
  const pairs = xs.filter((i) => large.has(i.key));
  return { compared: pairs.length, different: pairs.filter((i) => large.get(i.key) !== i.src).length };
}

export function judgeResponsive(bps, css, canonical) {
  const ok = (names) => names.filter((n) => bps[n] && !bps[n].error);
  const mobile = ['xs', 'sm'];
  const small = ['xs', 'sm', 'md'];
  const gates = {};
  const checks = {};
  const evidence = {};
  // An observed failure stands even when another breakpoint could not be measured.
  const gate = (names, fails) => (ok(names).some(fails) ? 'fail' : ok(names).length === names.length ? 'pass' : 'inconclusive');
  const put = (id, names, fails, severity, detail) => {
    const state = gate(names, fails);
    checks[`responsiveness/${id}`] = state === 'pass' ? null : state === 'fail' ? severity : 'inconclusive';
    if (state === 'fail') evidence[`responsiveness/${id}`] = detail();
    return state;
  };

  const overflowAt = (n) => bps[n].overflow;
  const overflowDetail = () => ok(canonical).filter(overflowAt).map((n) => ({
    breakpoint: n, scroll_width: bps[n].scroll_width, client_width: bps[n].client_width, offenders: bps[n].overflow_offenders,
    ...(bps[n].overflow_hidden_on_root && { note: 'overflow-x: hidden on <html>/<body> does not stop sideways swiping on phones; put it on a wrapper element or fix the offender' }),
  }));
  gates.Resp1 = put('horizontal-overflow', canonical, overflowAt, 'CRITICAL', overflowDetail);
  if (gates.Resp1 === 'fail') evidence.Resp1 = overflowDetail();

  const tapFails = (n) => bps[n].tap_targets.eligible_failing > 0;
  const tapDetail = () => ok(mobile).filter(tapFails).map((n) => ({ breakpoint: n, failing: bps[n].tap_targets.failing.slice(0, 8), excluded: bps[n].tap_targets.excluded }));
  gates.Resp2 = put('tap-target-aa', mobile, tapFails, 'HIGH', tapDetail);
  if (gates.Resp2 === 'fail') evidence.Resp2 = tapDetail();

  const aaa = ok(['xs']).length ? bps.xs.tap_targets.aaa.pct : null;
  checks['responsiveness/tap-target-aaa'] = aaa === null ? 'inconclusive' : aaa >= 90 ? null : aaa >= 50 ? 'LOW' : 'MEDIUM';
  if (aaa !== null && aaa < 90) evidence['responsiveness/tap-target-aaa'] = `${aaa} % of tap targets reach 44 × 44 px at 320 px width`;

  const tinyProse = (n) => Object.keys(bps[n].prose_font_sizes).some((s) => Number(s) < 16);
  put('body-font-size', small, tinyProse, 'MEDIUM', () => ok(small).filter(tinyProse).map((n) => ({ breakpoint: n, distribution: bps[n].prose_font_sizes })));
  put('input-font-size', small, (n) => bps[n].small_inputs.length > 0, 'HIGH', () => ok(small).flatMap((n) => bps[n].small_inputs.slice(0, 5).map((i) => ({ breakpoint: n, ...i }))).slice(0, 8));

  const any = ok(canonical);
  const meta = any.length ? bps[any[0]].viewport_meta : null;
  const one = (id, applies, severity, detail) => {
    checks[`responsiveness/${id}`] = !any.length ? 'inconclusive' : applies ? severity : null;
    if (any.length && applies) evidence[`responsiveness/${id}`] = detail;
  };
  one('viewport-zoom-lock', zoomLocked(meta), 'HIGH', meta);
  const rules = (css.match(/@(media|container)\b/g) ?? []).length;
  one('media-query-coverage', rules === 0 && gates.Resp1 === 'fail', 'CRITICAL', 'no @media or @container rule in any stylesheet, and the layout overflows');
  const dims = any.length ? bps[any.at(-1)].img_missing_dimensions : [];
  one('img-dimensions', dims.length > 0, 'MEDIUM', { count: dims.length, selectors: dims.slice(0, 8) });
  const sticky = any.some((n) => bps[n].fixed_or_sticky);
  const safeArea = /safe-area-inset/.test(css);
  one('safe-area-inset', sticky && /viewport-fit\s*=\s*cover/i.test(meta ?? '') && !safeArea, 'LOW', 'viewport-fit=cover with a fixed or sticky element, but no env(safe-area-inset-*)');

  const both = ok(['xs', 'xl']).length === 2;
  const srcset = both ? srcsetDifferentiation(bps.xs.srcset_current, bps.xl.srcset_current) : null;
  checks['responsiveness/srcset-effectiveness'] = !both ? 'inconclusive' : srcset.compared > 0 && srcset.different === 0 ? 'LOW' : null;
  if (checks['responsiveness/srcset-effectiveness'] === 'LOW') evidence['responsiveness/srcset-effectiveness'] = `0 of ${srcset.compared} responsive images load a different file at 320 px and 1280 px`;

  put('content-clipping', canonical, (n) => bps[n].content_clipping > 0, 'MEDIUM', () => ok(canonical).filter((n) => bps[n].content_clipping > 0).map((n) => ({ breakpoint: n, count: bps[n].content_clipping, selectors: bps[n].content_clipping_selectors })));

  return {
    gates, checks, evidence,
    global: { viewport_meta: meta, media_rules: rules, safe_area_inset: safeArea, fixed_or_sticky: sticky, srcset },
  };
}
