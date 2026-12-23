// Pure helpers for routes.mjs.

// Same-origin pages in link order, sitemap entries last (mapped onto the audited origin).
export function pickRoutes(url, links, sitemap, limit) {
  const base = new URL(url);
  const norm = (u) => `${u.origin}${u.pathname.replace(/\/$/, '')}`;
  const seen = new Set([norm(base)]);
  const out = [];
  for (const raw of [...links, ...sitemap.map((l) => { try { return base.origin + new URL(l).pathname; } catch { return ''; } })]) {
    let u;
    try { u = new URL(raw, base); } catch { continue; }
    if (u.origin !== base.origin || /\.(?!html?$)[a-z0-9]{2,5}$/i.test(u.pathname) || /log-?out|sign-?out|abmelden|delete|unsubscribe/i.test(u.pathname)) continue;
    if (seen.has(norm(u))) continue;
    seen.add(norm(u));
    out.push(u.origin + u.pathname);
    if (out.length === limit) break;
  }
  return out;
}

export function routeProblems(route, all, matchPlaceholder) {
  if (route.error) return [`did not load: ${route.error}`];
  const out = [];
  if (route.status >= 400) out.push(`HTTP ${route.status}`);
  if (route.text.length <= 50) out.push('no visible content');
  if (route.errors.length) out.push(`uncaught error: ${route.errors[0]}`);
  if (route.overflow) out.push('scrolls sideways at 320 px');
  if (!route.title) out.push('no title');
  else if (all.some((o) => o !== route && o.title === route.title)) out.push(`title shared with another page: "${route.title}"`);
  const hit = route.text.split('\n').map(matchPlaceholder).find(Boolean);
  if (hit) out.push(`possible placeholder text: "${hit}"`);
  return out;
}
