#!/usr/bin/env node
// Cat 9 Responsiveness: measures every breakpoint, decides Resp1, Resp2 and the Cat 9 checks.
//
//   node responsive.mjs <url> [--out <run-dir>]
//
// Prints one JSON object; with --out also writes <run-dir>/responsive.json and
// <run-dir>/responsive/<breakpoint>.png. Exit 3 = browser missing or blocked (→ INCONCLUSIVE).

import { lstatSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { emit, parseArgs, requireUrl, usageError, writeOwn } from './lib/cli.mjs';
import { newPage, visit } from './lib/browser.mjs';
import { settle } from './lib/dom-helpers.mjs';
import { guardNetwork, redactUrl } from './lib/http.mjs';
import { judgeResponsive } from './lib/responsive-rules.mjs';
import { launchChromium, runMain } from './lib/runtime.mjs';
import { evaluateTapTargets } from './lib/tap-targets.mjs';

export const BREAKPOINTS = [
  { name: 'xs', width: 320, height: 568, mobile: true },
  { name: 'sm', width: 375, height: 667, mobile: true },
  { name: 'md', width: 768, height: 1024, mobile: true },
  { name: 'lg', width: 1024, height: 768 },
  { name: 'xl', width: 1280, height: 800 },
  { name: 'xxl', width: 1920, height: 1080, reportOnly: true },
];

// Runs inside the page. Collects raw facts only; all decisions happen in Node.
function collect(mobile) {
  const { hiddenReason, selector, clean, ownText, words, parent, deepAll } = globalThis.__v2p;
  const root = document.documentElement;
  const vw = root.clientWidth;

  // Tap targets
  const targetEls = deepAll('button, a[href], input:not([type="hidden"]), select, [role="button"]');
  const targets = targetEls.map((el, i) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    // Inline exception: a real sentence surrounds the target, i.e. text that belongs to no target.
    const sentence = el.parentElement?.closest('p, li, blockquote, figcaption, td, dd');
    let inline = false;
    if (cs.display === 'inline' && sentence) {
      const inTargets = targetEls.filter((t) => sentence.contains(t) && !targetEls.some((o) => o !== t && o.contains(t)))
        .reduce((n, t) => n + clean(t.textContent).length, 0);
      inline = clean(sentence.textContent).length - inTargets >= 10;
    }
    const ua = el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(el.type) && cs.appearance !== 'none' && Math.round(r.width) === 13 && Math.round(r.height) === 13;
    const related = [];
    targetEls.forEach((o, j) => { if (j !== i && (el.contains(o) || o.contains(el))) related.push(j); });
    return { i, selector: selector(el), x: r.left, y: r.top + scrollY, w: r.width, h: r.height, hidden: hiddenReason(el), inline, ua, related };
  });

  // Horizontal overflow. On phones a page wider than the screen can be swiped sideways even with
  // overflow-x: hidden on <html>/<body>; on desktop that declaration does stop the scrolling.
  const rootX = getComputedStyle(root).overflowX;
  const viewportX = rootX !== 'visible' ? rootX : getComputedStyle(document.body).overflowX;
  const wider = root.scrollWidth > vw;
  const overflow = wider && (mobile || !['hidden', 'clip'].includes(viewportX));
  const offenders = [];
  if (wider) {
    for (const el of deepAll()) {
      const r = el.getBoundingClientRect();
      if (r.right <= vw + 1 || hiddenReason(el)) continue;
      let contained = false;
      for (let p = parent(el); p && p !== document.body; p = parent(p)) {
        if (getComputedStyle(p).overflowX !== 'visible') { contained = true; break; }
      }
      if (!contained) offenders.push({ selector: selector(el), right: Math.round(r.right) });
    }
    offenders.sort((a, b) => b.right - a.right);
  }

  // Prose vs. non-prose font sizes. A list item's nested lists are not its own text.
  const prose = {};
  let smallestNonProse = null;
  for (const el of deepAll('p, li')) {
    if (hiddenReason(el)) continue;
    const size = Math.round(parseFloat(getComputedStyle(el).fontSize));
    const nested = [...el.querySelectorAll('ul, ol, p')].filter((x) => x.parentElement.closest('p, li') === el).reduce((n, x) => n + words(x.textContent), 0);
    const count = words(el.textContent) - nested;
    if (count >= 15) prose[size] = (prose[size] ?? 0) + 1;
    else if (count > 0 && (smallestNonProse === null || size < smallestNonProse)) smallestNonProse = size;
  }

  const NON_TEXT = ['checkbox', 'radio', 'range', 'color', 'file', 'submit', 'button', 'reset', 'image', 'hidden'];
  const smallInputs = deepAll('input, textarea, select')
    .filter((el) => !NON_TEXT.includes((el.getAttribute('type') || '').toLowerCase()) && !hiddenReason(el))
    .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
    .map((el) => ({ selector: selector(el), size: parseFloat(getComputedStyle(el).fontSize) }));

  const fixedOrSticky = deepAll().some((el) => {
    const p = getComputedStyle(el).position;
    return (p === 'fixed' || p === 'sticky') && !hiddenReason(el);
  });

  const imgs = deepAll('img').filter((i) => !hiddenReason(i));
  const clipped = [];
  for (const el of deepAll()) {
    if (!ownText(el) || hiddenReason(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.textOverflow === 'ellipsis' || cs.display === 'inline') continue;
    if (el.scrollWidth > el.clientWidth + 4 && el.clientWidth > 0) clipped.push(selector(el));
  }

  return {
    viewport_meta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? null,
    overflow,
    overflow_hidden_on_root: wider && ['hidden', 'clip'].includes(viewportX),
    scroll_width: root.scrollWidth,
    client_width: vw,
    overflow_offenders: offenders.slice(0, 3),
    targets,
    prose_font_sizes: prose,
    smallest_non_prose_font_size: smallestNonProse,
    small_inputs: smallInputs,
    fixed_or_sticky: fixedOrSticky,
    img_missing_dimensions: imgs.filter((i) => !(i.hasAttribute('width') && i.hasAttribute('height')) && !/\d/.test(getComputedStyle(i).aspectRatio)).map(selector),
    srcset_current: imgs.filter((i) => i.currentSrc && (i.hasAttribute('srcset') || i.closest('picture')?.querySelector('source[srcset]')))
      .map((i) => ({ key: selector(i), src: i.currentSrc })),
    content_clipping: clipped.length,
    content_clipping_selectors: clipped.slice(0, 5),
    inline_css: [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n') + [...document.querySelectorAll('[style]')].map((e) => e.getAttribute('style')).join('\n'),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2), { values: ['--out'] });
  const url = requireUrl(opts._[0], 'usage: node responsive.mjs <url> [--out <run-dir>]');
  const shots = opts.out ? join(opts.out, 'responsive') : null;
  if (shots && lstatSync(shots, { throwIfNoEntry: false })?.isSymbolicLink()) usageError(`${shots} is a symbolic link. Choose another --out directory.`);
  if (shots) mkdirSync(shots, { recursive: true });

  await guardNetwork(url);
  const browser = await launchChromium();
  const breakpoints = {};
  let css = '';
  try {
    for (const bp of BREAKPOINTS) {
      const { context, page } = await newPage(browser, { viewport: { width: bp.width, height: bp.height }, isMobile: !!bp.mobile, hasTouch: !!bp.mobile });
      const sheets = [];
      page.on('response', (res) => {
        if (res.request().resourceType() === 'stylesheet') sheets.push(res.text().catch(() => ''));
      });
      try {
        const { status, blocked } = await visit(page, url);
        if (blocked) throw new Error(blocked);
        if (status >= 400) throw new Error(`HTTP ${status}`);
        await page.waitForTimeout(500);
        await settle(page);
        const { targets, inline_css: inlineCss, ...raw } = await page.evaluate(collect, !!bp.mobile);
        if (!css) css = `${inlineCss}\n${(await Promise.all(sheets)).join('\n')}`;
        if (shots) writeOwn(join(shots, `${bp.name}.png`), await page.screenshot({ fullPage: true }));
        breakpoints[bp.name] = { ...raw, tap_targets: evaluateTapTargets(targets) };
      } catch (err) {
        breakpoints[bp.name] = { error: err.message.split('\n')[0] };
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const canonical = BREAKPOINTS.filter((b) => !b.reportOnly).map((b) => b.name);
  emit({ part: 'responsive', url: redactUrl(url), ...judgeResponsive(breakpoints, css, canonical), breakpoints }, opts.out, 'responsive');
}

runMain(main);
