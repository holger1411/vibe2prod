// Functions that run inside the audited page (serialised by page.evaluate). Each is self-contained
// and only collects facts; globalThis.__v2p comes from dom-helpers.mjs.

// Meta data from the raw HTML: what crawlers and link previews see without running scripts.
// Runs in a blank page, so nothing from the document is loaded or executed.
export function parseRaw(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = (sel) => doc.querySelector(sel)?.getAttribute('content')?.trim() ?? null;
  const jsonld = [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => {
    try { const d = JSON.parse(s.textContent); return (Array.isArray(d) ? d : d['@graph'] ?? [d]); } catch { return [{ invalid: true }]; }
  });
  const text = doc.body?.cloneNode(true);
  const noscript = [...(text?.querySelectorAll('noscript') ?? [])].map((n) => n.textContent).join(' ').trim();
  text?.querySelectorAll('script, style, noscript, template').forEach((e) => e.remove());
  return {
    title: doc.querySelector('title')?.textContent.trim() ?? null,
    description: meta('meta[name="description" i]'),
    og: Object.fromEntries(['title', 'description', 'image', 'url', 'type'].map((k) => [k, meta(`meta[property="og:${k}"]`)])),
    twitter: Object.fromEntries(['card', 'title', 'image'].map((k) => [k, meta(`meta[name="twitter:${k}"], meta[property="twitter:${k}"]`)])),
    canonicals: [...doc.querySelectorAll('link[rel~="canonical"]')].map((l) => l.getAttribute('href') ?? ''),
    author: meta('meta[name="author"]'),
    generator: meta('meta[name="generator"]'),
    icon: doc.querySelector('link[rel~="icon"]')?.getAttribute('href') ?? null,
    appleIcon: !!doc.querySelector('link[rel^="apple-touch-icon"]'),
    manifest: doc.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null,
    themeColor: !!doc.querySelector('meta[name="theme-color"]'),
    jsonld: jsonld.map((n) => ({ type: [].concat(n?.['@type'] ?? []).join(','), name: n?.name ?? null, url: n?.url ?? null, description: n?.description ?? null, sameAs: n?.sameAs ?? null, invalid: !!n?.invalid })),
    textLength: (text?.textContent ?? '').replace(/\s+/g, ' ').trim().length,
    hasH1: !!text?.querySelector('h1'),
    noscriptLength: noscript.replace(/<[^>]+>/g, '').trim().length,
    insecure: [...doc.querySelectorAll('script[src], img[src], iframe[src], link[rel="stylesheet"][href]')].map((e) => e.getAttribute('src') ?? e.getAttribute('href')).filter((u) => /^http:/i.test(u)),
    builder: {
      scripts: [...doc.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')).filter((s) => /gpteng\.co|gptengineer/i.test(s)),
      attributes: doc.querySelectorAll('[data-lov-id], [data-lov-name], [data-component-path], [data-component-name]').length,
    },
  };
}

export function collectPage() {
  const { hiddenReason, selector, clean, ownText, words, accName, region, parent, deepAll } = globalThis.__v2p;
  // Content that fades in on scroll is part of the page even while it is transparent.
  const visible = (el) => [null, 'transparent'].includes(hiddenReason(el));
  const all = deepAll();
  const reactProps = (el) => { const k = Object.keys(el).find((x) => x.startsWith('__reactProps$') || x.startsWith('__reactEventHandlers$')); return k ? el[k] : null; };
  const reactPage = all.some((el) => reactProps(el));
  // Handlers frameworks attach without a listener on the element itself.
  const frameworkClick = (el) => {
    for (let e = el; e && e !== document.body; e = parent(e)) {
      if (typeof reactProps(e)?.onClick === 'function' || e._vei?.onClick || typeof e.__click === 'function' || e.onclick) return true;
    }
    return false;
  };

  const images = deepAll('img').map((i) => ({
    selector: selector(i), src: i.getAttribute('src'), current: i.currentSrc, alt: i.getAttribute('alt'), visible: visible(i), rendered: !!i.parentElement?.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
    width: Math.round(i.getBoundingClientRect().width), natural: i.naturalWidth,
    responsive: i.hasAttribute('srcset') || !!i.closest('picture')?.querySelector('source[srcset]'),
    adjacent: clean(i.closest('figure')?.querySelector('figcaption')?.textContent) || clean(i.closest('a')?.textContent) || clean(i.nextElementSibling?.textContent).slice(0, 200),
  }));

  const anchors = deepAll('a');
  const links = anchors.filter((a) => a.hasAttribute('href')).map((a) => ({
    selector: selector(a), raw: a.getAttribute('href'), href: a.href, text: clean(a.textContent), name: accName(a),
    ariaLabel: clean(a.getAttribute('aria-label')) || null, visible: visible(a), region: region(a),
  }));

  // Controls that look clickable but may do nothing, and elements that act as links without being one.
  // page-audit.mjs completes `listener` through the DevTools protocol.
  const candidates = [];
  const elements = globalThis.__v2p.state.candidates = [];
  const add = (el, kind) => { if (candidates.length < 150) { elements.push(el); candidates.push({ kind, selector: selector(el), text: accName(el).slice(0, 80), region: region(el), handled: frameworkClick(el) }); } };
  const DEAD_HREF = /^(#|javascript:\s*(void\(0\)|;)?;?)?$/i;
  for (const a of anchors) if (visible(a) && a.hasAttribute('href') && DEAD_HREF.test(a.getAttribute('href').trim())) add(a, 'link without a target');
  // "#/route" belongs to hash routers, "#top" always works.
  for (const a of anchors) {
    const id = (a.getAttribute('href') ?? '').match(/^#([^/!].*)$/)?.[1];
    let decoded = id;
    try { decoded = decodeURIComponent(id); } catch {}
    const scopes = [document, a.getRootNode()];
    if (id && id !== 'top' && visible(a) && !scopes.some((s) => s.getElementById?.(id) || s.getElementById?.(decoded)) && !document.getElementsByName(decoded).length) add(a, 'link to a missing section');
  }
  const DECLARATIVE = '[popovertarget], [commandfor], [data-bs-toggle], [data-toggle], [x-on\\:click], [\\@click], [hx-get], [hx-post], [data-action]';
  for (const b of deepAll('button, [role="button"]')) {
    if (!visible(b) || b.disabled || b.matches(DECLARATIVE) || b.closest('summary, a[href], label')) continue;
    const form = b.closest('form');
    if (form && (b.getAttribute('type') ?? 'submit') === 'submit') continue;
    add(b, 'button without an action');
  }
  for (const f of deepAll('form')) {
    if (!visible(f) || f.hasAttribute('action') || f.matches('[hx-post], [hx-get], [x-on\\:submit], [data-netlify], [netlify]')) continue;
    const props = reactProps(f);
    if (typeof props?.onSubmit === 'function' || typeof props?.action === 'function' || f._vei?.onSubmit || f.onsubmit) continue;
    add(f, 'form without a submit target');
  }
  for (const el of all) {
    if (/^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|SUMMARY|OPTION|HTML|BODY)$/.test(el.tagName) || el.getAttribute('role') === 'button') continue;
    const own = typeof reactProps(el)?.onClick === 'function' || el._vei?.onClick || typeof el.__click === 'function' || !!el.onclick;
    const pointer = getComputedStyle(el).cursor === 'pointer' && getComputedStyle(el.parentElement ?? el).cursor !== 'pointer';
    if (!(own || pointer) || !visible(el) || el.closest('a[href], button, label, summary') || el.querySelector('a[href], button, input')) continue;
    add(el, own ? 'clickable non-link' : 'pointer cursor on a non-link');
  }

  // Text a reader has to judge
  const textBlocks = all.filter((el) => ownText(el) && visible(el) && !/^(SCRIPT|STYLE|NOSCRIPT|CODE|PRE)$/.test(el.tagName) && !el.closest('pre, code'))
    .map((el) => ({ selector: selector(el), tag: el.tagName.toLowerCase(), text: clean(el.textContent).slice(0, 400) }));

  const sections = [...document.querySelectorAll('section, main > div, [role="region"]')].filter(visible)
    .filter((s) => !s.querySelector('section')).map((s) => ({ selector: selector(s), text: clean(s.innerText).slice(0, 4000) }));

  const badge = links.filter((l) => l.visible && /lovable\.dev|bolt\.new|v0\.(app|dev)|base44\.com|replit\.com/i.test(l.href) && /edit with|made with|built with|made in/i.test(l.name)).map((l) => l.selector);

  // Typography
  const paragraphs = deepAll('p').filter((p) => visible(p) && words(p.textContent) > 40);
  const align = (p) => getComputedStyle(p).textAlign;
  const requested = new Map();
  const families = new Set();
  for (const el of all) {
    if (!ownText(el) || !visible(el)) continue;
    const cs = getComputedStyle(el);
    const family = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    if (!/mono|code|courier|consolas|menlo/i.test(family) && !/icon|symbol|awesome/i.test(family)) families.add(family);
    requested.set(`${family}|${cs.fontWeight}|${cs.fontStyle}`, { family, weight: Number(cs.fontWeight), italic: /italic|oblique/.test(cs.fontStyle) });
  }

  // Forms
  const FIELD = { email: /e-?mail/i, tel: /phone|telefon|mobile|\btel\b/i, name: /\b(full|first|last|your)?[-_ ]?name\b|vorname|nachname/i, address: /street|address|city|postal|\bzip\b|adresse|plz/i, url: /website|\burl\b/i };
  const inputs = deepAll('input:not([type="hidden"]), textarea').filter(visible).map((i) => {
    const hint = [i.name, i.id, i.placeholder, i.labels?.[0]?.textContent, i.getAttribute('aria-label')].join(' ');
    const kind = Object.keys(FIELD).find((k) => FIELD[k].test(hint)) ?? null;
    return { selector: selector(i), type: i.type, kind, autocomplete: i.getAttribute('autocomplete') };
  });

  // Visual order that CSS moved away from the DOM order. Only flex/grid reordering is measured:
  // comparing whole pages by position flags every ordinary multi-column card grid.
  const reordered = [];
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (!/flex|grid/.test(cs.display)) continue;
    const kids = [...el.children].filter((k) => visible(k) && (k.matches('a[href], button, input, h1, h2, h3, h4') || k.querySelector('a[href], button, input, h1, h2, h3, h4')));
    if (kids.length < 2 || !(/reverse/.test(cs.flexDirection) && /flex/.test(cs.display)) && !kids.some((k) => getComputedStyle(k).order !== '0')) continue;
    const pos = kids.map((k) => k.getBoundingClientRect());
    if (pos.some((r, i) => i > 0 && (r.top < pos[i - 1].top - 12 || (Math.abs(r.top - pos[i - 1].top) <= 12 && r.left < pos[i - 1].left)))) reordered.push(selector(el));
  }

  const rgb = (c) => c.match(/[\d.]+/g)?.map(Number) ?? [];
  const background = [document.body, document.documentElement].map((e) => rgb(getComputedStyle(e).backgroundColor)).find((c) => c.length === 3 || c[3] > 0) ?? [255, 255, 255];
  const [r, g, b] = background;

  return {
    title: document.title.trim(),
    lang: document.documentElement.getAttribute('lang'),
    viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? null,
    icon: document.querySelector('link[rel~="icon"]')?.href ?? null,
    images, links, candidates, textBlocks, sections, badge, inputs, reordered, reactPage,
    centered: { count: paragraphs.filter((p) => align(p) === 'center').length, total: paragraphs.length, selectors: paragraphs.filter((p) => align(p) === 'center').slice(0, 5).map(selector) },
    justified: paragraphs.filter((p) => align(p) === 'justify' && getComputedStyle(p).hyphens !== 'auto' && !p.textContent.includes('\u00ad')).map(selector),
    fonts: { requested: [...requested.values()], families: [...families], faces: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => ({ family: f.family.replace(/["']/g, ''), weight: f.weight, style: f.style })) },
    headings: deepAll('h1, h2, h3, h4, h5, h6').filter((h) => hiddenReason(h) !== 'not-rendered').map((h) => Number(h.tagName[1])),
    hasMain: deepAll('main, [role="main"]').length > 0,
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    darkBackground: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.2,
    inlineCss: [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n'),
    webmcp: { forms: document.querySelectorAll('form[toolname][tooldescription]').length, api: 'modelContext' in navigator },
  };
}

// Pastes a probe into each text field; a field that cancels the paste and inserts nothing blocks it.
export function probePaste() {
  const { hiddenReason, selector, deepAll } = globalThis.__v2p;
  const blocked = [];
  const fields = deepAll('input, textarea').filter((i) => /^(text|email|password|tel|url|search|number|textarea)$/.test(i.type) && !hiddenReason(i) && !i.disabled && !i.readOnly).slice(0, 15);
  for (const f of fields) {
    const before = f.value;
    const data = new DataTransfer();
    data.setData('text/plain', '123456');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    f.dispatchEvent(event);
    if (event.defaultPrevented && f.value === before && !fields.some((x) => x.value === '1')) blocked.push(selector(f));
    f.value = before;
  }
  return blocked;
}

// 200 % text size: compares the page with itself, so what was already clipped is not blamed on zoom.
export async function probeTextZoom() {
  const { hiddenReason, selector, ownText, deepAll } = globalThis.__v2p;
  const root = document.documentElement;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const measure = () => {
    const clipped = new Set();
    for (const el of deepAll()) {
      if (!ownText(el) || hiddenReason(el)) continue;
      const cs = getComputedStyle(el);
      if (/hidden|clip/.test(cs.overflowX + cs.overflowY) && cs.textOverflow !== 'ellipsis' && (el.scrollHeight > el.clientHeight + 4 || el.scrollWidth > el.clientWidth + 4)) clipped.add(el);
    }
    const controls = deepAll('a[href], button, input, select, textarea').filter((e) => !hiddenReason(e)).slice(0, 200);
    const boxes = controls.map((e) => e.getBoundingClientRect());
    const overlaps = new Set();
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      if (controls[i].contains(controls[j]) || controls[j].contains(controls[i])) continue;
      const w = Math.min(boxes[i].right, boxes[j].right) - Math.max(boxes[i].left, boxes[j].left);
      const h = Math.min(boxes[i].bottom, boxes[j].bottom) - Math.max(boxes[i].top, boxes[j].top);
      if (w > 4 && h > 4) overlaps.add(controls[i]);
    }
    return { overflow: root.scrollWidth > root.clientWidth, clipped, overlaps };
  };
  const before = measure();
  const inline = root.style.fontSize;
  root.style.setProperty('font-size', `${parseFloat(getComputedStyle(root).fontSize) * 2}px`, 'important');
  await frame();
  const after = measure();
  root.style.removeProperty('font-size');
  if (inline) root.style.fontSize = inline;
  await frame();
  const fresh = (k) => [...after[k]].filter((e) => !before[k].has(e)).slice(0, 5).map(selector);
  return { overflow: after.overflow && !before.overflow, clipped: fresh('clipped'), overlaps: fresh('overlaps') };
}

// Style snapshot used to tell whether focusing an element changes anything a sighted user can see.
export function prepareFocusWalk() {
  const { hiddenReason, selector, deepAll, parent } = globalThis.__v2p;
  const contains = (a, b) => { for (let e = b; e; e = parent(e)) if (e === a) return true; return false; };
  const hitTest = (x, y) => { let e = document.elementFromPoint(x, y); while (e?.shadowRoot) { const inner = e.shadowRoot.elementFromPoint(x, y); if (!inner || inner === e) break; e = inner; } return e; };
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('*, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const look = (el) => [el, el.parentElement].filter(Boolean).map((e) => {
    const cs = getComputedStyle(e);
    return [cs.outlineStyle === 'none' || cs.outlineWidth === '0px' ? 'none' : cs.outline, cs.boxShadow, cs.borderColor, cs.borderWidth, cs.backgroundColor, cs.color, cs.textDecoration, cs.opacity, cs.transform].join('|');
  }).join('||');
  const before = new Map(deepAll('a[href], button, input, select, textarea, summary, [tabindex]').map((e) => [e, look(e)]));
  const seen = new Set();
  const { state } = globalThis.__v2p;
  state.unseen = [];
  // The blinking caret already shows focus in a text field (WCAG 2.4.7).
  const hasCaret = (el) => (el.matches('textarea, input:not([type]), input:is([type=text], [type=email], [type=search], [type=password], [type=tel], [type=url], [type=number])') || el.isContentEditable) && getComputedStyle(el).caretColor !== 'rgba(0, 0, 0, 0)';
  state.focusStep = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el === document.body || seen.has(el)) return null;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (hiddenReason(el)) return { skipped: true };
    const points = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].map(([x, y]) => [r.left + r.width * x, r.top + r.height * y])
      .filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
    const covers = points.map(([x, y]) => hitTest(x, y)).map((hit) => (!hit || contains(el, hit) || contains(hit, el) || (el.labels && [...el.labels].some((l) => l.contains(hit))) ? null : hit));
    // WCAG 2.4.11 (AA) is only failed when nothing of the focused element stays visible.
    const obscured = getComputedStyle(el).pointerEvents !== 'none' && points.length > 0 && covers.every(Boolean);
    const unchanged = before.has(el) && before.get(el) === look(el) && !hasCaret(el);
    if (unchanged) state.unseen.push(el);
    return { selector: selector(el), unchanged, obscuredBy: obscured ? selector(covers[0]) : null };
  };
}
