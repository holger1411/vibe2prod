// Installed into every page before its own scripts run (lib/browser.mjs); the collectors use
// globalThis.__v2p. Must stay self-contained: it is serialised and runs in the browser.
export function installHelpers() {
  const SR_CLASSES = ['sr-only', 'visually-hidden', 'screen-reader-text', 'a11y-hidden'];
  // Crosses shadow roots, so web components are seen like the rest of the page.
  const parent = (el) => el.parentElement ?? el.getRootNode()?.host ?? null;
  const deepAll = (match = '*') => {
    const out = [];
    const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (match === '*' || e.matches(match)) out.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
    if (document.body) walk(document.body);
    return out;
  };
  const visibleText = () => {
    const parts = [document.body?.innerText ?? ''];
    for (const e of deepAll()) if (e.shadowRoot) for (const c of e.shadowRoot.children) if (!/^(STYLE|SCRIPT|TEMPLATE)$/.test(c.tagName)) parts.push(c.innerText ?? '');
    return parts.join('\n').trim();
  };
  const hiddenPattern = (el) => {
    for (let e = el; e && e.nodeType === 1; e = parent(e)) {
      if (SR_CLASSES.some((c) => e.classList.contains(c))) return true;
      const cs = getComputedStyle(e);
      if ((cs.clip || '').replace(/\s/g, '') === 'rect(0px,0px,0px,0px)') return true;
      if ((cs.clipPath || '').replace(/\s/g, '') === 'inset(50%)') return true;
    }
    return false;
  };
  const hiddenReason = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || !el.checkVisibility({ visibilityProperty: true })) return 'not-rendered';
    if (!el.checkVisibility({ opacityProperty: true })) return 'transparent';
    if (r.width <= 1 && r.height <= 1) return '1px';
    if (hiddenPattern(el)) return 'visually-hidden-pattern';
    return null;
  };
  const selector = (el) => {
    const parts = [];
    for (let e = el, depth = 0; e && e.nodeType === 1 && depth < 4; e = e.parentElement, depth++) {
      let s = e.tagName.toLowerCase();
      if (e.id) { parts.unshift(`${s}#${CSS.escape(e.id)}`); break; }
      s += [...e.classList].slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
      const siblings = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === e.tagName) : [];
      if (siblings.length > 1) s += `:nth-of-type(${siblings.indexOf(e) + 1})`;
      parts.unshift(s);
    }
    return parts.join(' > ');
  };
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const ownText = (el) => clean([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
  const words = (s) => clean(s).split(' ').filter(Boolean).length;
  // Accessible name, simplified: enough for links and buttons.
  const accName = (el) => {
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    const ids = clean(el.getAttribute('aria-labelledby'));
    if (ids) {
      const t = clean(ids.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' '));
      if (t) return t;
    }
    const alts = [...el.querySelectorAll('img[alt]')].map((i) => i.alt).join(' ');
    return clean(el.textContent) || clean(alts) || clean(el.getAttribute('title')) || clean(el.value);
  };
  const region = (el) => {
    if (el.closest('footer')) return 'footer';
    if (el.closest('nav, header')) return 'nav';
    return 'main';
  };
  Object.defineProperty(globalThis, '__v2p', { value: Object.freeze({ hiddenReason, selector, clean, ownText, words, accName, region, parent, deepAll, visibleText, state: {} }) });
}

// Scrolls through the page so lazy images load and scroll-triggered content appears, then returns to the top.
export async function settle(page) {
  await page.evaluate(async () => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const step = Math.max(200, innerHeight * 0.8);
    for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 100; y += step, n++) { scrollTo({ top: y, behavior: 'instant' }); await pause(n < 30 ? 60 : 30); }
    scrollTo({ top: 0, behavior: 'instant' });
    await pause(300);
  });
}
