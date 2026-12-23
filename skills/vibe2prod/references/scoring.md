# Gates, verdict, and scores

The specification behind `scripts/gates.mjs` and `scripts/lib/scoring.mjs`. Nothing here is computed by hand. Changing a gate, threshold, or check list is a versioned change to the skill.

## Vetos

One failed veto means BLOCKED, whatever else passed.

| ID | Passes when |
|---|---|
| V1 | the page answers 2xx, shows more than 50 characters of **visible** text within 5 s after loading, and throws no uncaught error from its own scripts. A 401, 403, 429, or bot challenge, or a failed connection, is inconclusive. A certificate error is a failure |
| V2 | the page is served over HTTPS and the browser makes no `http:` or `ws:` request while loading. Passes on localhost |
| V3 | the page has a non-empty title |
| V4 | a viewport meta tag exists and does not lock zoom (`user-scalable=no`, `maximum-scale` ≤ 1) |
| V5 | the secret scan (Cat 8.5) finds no secret and no exposed `.env` or `.git`. An incomplete scan is inconclusive, never a pass |

## Gates

| ID | Passes when |
|---|---|
| P1 | median Lighthouse performance score of three runs ≥ 0.80 |
| P2 | median LCP ≤ 4000 ms |
| P3 | median CLS ≤ 0.25 |
| P4 | median TBT ≤ 600 ms |
| A1 | axe finds no violation with impact `critical` |
| A2 | axe finds no violation with impact `serious` |
| A3 | `<html>` has a non-empty `lang` |
| S1 | title is 30–60 characters |
| S2 | meta description is 50–160 characters |
| S3 | `og:title`, `og:description`, and `og:image` are filled in the raw HTML |
| S4 | the raw HTML has a canonical link |
| S5 | `robots.txt` exists and is not an HTML page, and an XML sitemap exists where `robots.txt` says, or at `/sitemap.xml`, `/sitemap-index.xml`, or `/sitemap_index.xml` |
| S6 | response headers plus HTML are at most 2 MB, the point where Googlebot stops reading |
| H1 | the W3C validator reports no HTML error. Its CSS messages do not count |
| Sec1 | `Strict-Transport-Security` is present |
| Sec2 | `X-Content-Type-Options` is `nosniff` |
| Sec3 | `Referrer-Policy` is present |
| R1 | the page's own scripts log no console error. Failed downloads belong to R4 |
| R2 | an unknown path answers 404 |
| R3 | the HTML is compressed (br, gzip, zstd) or smaller than 1400 bytes |
| R4 | no image, script, stylesheet, or font fails to load, and no fetch to the site's own origin. This covers error answers and requests that get no answer. Left out: cancelled requests, trackers this machine may block, a 401 or 403 to a fetch, and locally the paths a platform adds after deployment. Timeouts are inconclusive |
| As1 | an icon link exists, or `/favicon.ico` is an image |
| Resp1 | no sideways scrolling at 320, 375, 768, 1024, and 1280 px |
| Resp2 | no undersized tap target (24 × 24 px) at 320 and 375 px, after the WCAG 2.5.8 exceptions |
| AI1 | no unfinished placeholder text |
| AI2 | no placeholder URL in a link or image source |
| AI3 | no placeholder image, and no visible image without a source |

Header gates read the final response after redirects. S3, S4, S6, and H1 read the raw HTML, because crawlers and link previews do not run the page's scripts. Title, `lang`, and viewport are read from the rendered page.

## Verdict

1. Any failed veto: BLOCKED, without a percentage. The gate results are still listed.
2. Deferred (local) and inconclusive gates leave numerator and denominator.
3. If less than 90 % of the applicable gates were measured: INCOMPLETE, without a percentage. In practice up to two missing gates are fine.
4. `pct = passed / (passed + failed)`, rounded to one decimal: ≥ 95 READY, ≥ 85 Light Green, ≥ 70 NOT YET, ≥ 50 NEEDS WORK, below that BLOCKED.
5. A green band is capped at NOT YET when
   - Resp1, A1, R2 (live only), R4, or AI1 did not pass. Every visitor runs into these at once, so no percentage makes up for them
   - a veto was inconclusive
   - a local project has a CRITICAL finding in `vulnerabilities` or `dependency-integrity`

A gate that contradicts its own number (P1 "pass" with a score of 0.10) is rejected as an error.

**Reproducibility:** an unchanged site normally gets the same band. A metric right on a threshold can still flip between runs. Do not promise identical results.

## Readiness Score

| Category | Weight | Method |
|---|---|---|
| Performance | 17 | Lighthouse |
| Accessibility | 17 | Lighthouse |
| Responsiveness | 17 | checks |
| Security | 12 | checks |
| SEO & Meta | 12 | Lighthouse |
| AI-Slop | 8 | checks |
| Robustness | 7 | checks |
| Assets | 5 | checks |
| HTML Quality | 3 | checks |
| Stack Freshness | 2 | checks, local only |

- **Lighthouse:** score × weight. For accessibility and SEO, every failing audit shows its exact share, because Lighthouse averages those categories by fixed weights. Performance findings get **no** points: that score follows curves, and any number would be invented.
- **Checks:** every check has an equal share of its category's weight. It deducts once, at its worst severity: CRITICAL and HIGH the full share, MEDIUM half, LOW a quarter.
- Unmeasured and deferred checks give up their weight. What was measured is scaled to 100. With less than 60 % of the weight measured there is no score.
- Bands: 90 Polished, 75 Solid, with rough edges, 50 Functional, needs work, below that Rough. No label talks about shipping. That is 2Prod's question.

## Checks

| Category | Keys |
|---|---|
| Responsiveness (11) | `horizontal-overflow` `tap-target-aa` `tap-target-aaa` `body-font-size` `input-font-size` `viewport-zoom-lock` `media-query-coverage` `img-dimensions` `srcset-effectiveness` `safe-area-inset` `content-clipping` |
| Security (10) | `https-redirect` `hsts` `csp` `x-frame-options` `x-content-type-options` `referrer-policy` `permissions-policy` `cookie-flags` `mixed-content` `public-source-maps` |
| AI-Slop (11) | `placeholder-text` `placeholder-urls` `dead-controls` `fake-navigation` `placeholder-images` `fake-social-proof` `alt-text-quality` `hallucinated-meta` `builder-leftovers` `duplicate-sections` `leaked-secrets` |
| Robustness (18) | `console-errors` `compression` `caching-headers` `reduced-motion` `viewport-meta` `custom-404` `noscript` `focus-visibility` `form-autocomplete` `paste-blocking` `transition-all` `color-scheme` `centered-text` `justified-text` `text-zoom` `focus-obscured` `reading-order` `link-names` |
| Assets (10) | `image-formats` `responsive-images` `broken-links` `font-loading` `favicon` `apple-touch-icon` `manifest` `theme-color` `fake-bold-italic` `font-sprawl` |
| HTML Quality (4) | `html-errors` `css-messages` `html-warnings` `semantic-structure` |
| Stack Freshness (3 + n) | `node-runtime` `vulnerabilities` `dependency-integrity`, plus `pkg:<name>` per watched package |

## Severity

- **CRITICAL:** stops people from using the site or exposes it: leaked secret, sideways scrolling, insecure requests, a dependency with a critical advisory or one that does not exist.
- **HIGH:** clearly hurts visitors, search, or trust: invisible focus, placeholder in the hero, scaffold title, broken internal link, missing security header.
- **MEDIUM:** should be fixed: old image formats, form fields without `autocomplete`, vague link names.
- **LOW:** nice to have: theme colour, manifest, source maps, `transition: all`.

The references name the severity of each check. Design notes and Cat 11 have none.
