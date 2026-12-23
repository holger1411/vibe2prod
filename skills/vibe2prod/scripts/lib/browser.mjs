// Shared page handling for the browser-based measurements.
import { installHelpers } from './dom-helpers.mjs';
import { isPrivateHost, leavesPublicWeb, publicAuditOnly, request } from './http.mjs';
import { isBotWall } from './page-rules.mjs';

export async function newPage(browser, options = {}) {
  const context = await browser.newContext(options);
  // Before any script of the page runs, so the page cannot supply its own helpers.
  await context.addInitScript(installHelpers);
  // The page of a public site has no business on this machine or in its network.
  if (publicAuditOnly()) await context.route((u) => /^https?:$/.test(u.protocol) && isPrivateHost(u.hostname), (route) => route.abort());
  return { context, page: await context.newPage() };
}

// Loads the URL. `blocked` says why nothing about the site itself was measured, or is null.
export async function visit(page, url) {
  // The browser follows redirects by itself, so the chain is checked before it starts.
  const refused = 'the page redirects to a private network address';
  if (publicAuditOnly() && (await request(url)).error === 'PRIVATE_ADDRESS') return { status: null, landed: url, blocked: refused };
  const response = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  const status = response?.status() ?? null;
  const landed = response?.url() ?? url; // after redirects
  if (await leavesPublicWeb(page.url())) return { status, landed, blocked: refused };
  if (response && isBotWall({ status, headers: new Headers(response.headers()) })) {
    return { status, landed, blocked: `the site answered the browser with HTTP ${status} (bot protection or access control)` };
  }
  return { status, landed, blocked: null };
}
