# Applying fixes

Input such as `Fix 1-5, 7`, `Fix all`, `Skip`, or "the first three and number 7" refers to the finding numbers in the report.

## Before you edit

- Edit **source files**, never build output (`dist`, `build`, `out`, `.next`, `.output`). The next build overwrites it.
- For a live URL, make sure this directory is that site's source. If not, write `fix-me.md` instead.
- If the working tree has uncommitted changes, say so, so that the user can tell their work from yours.
- Do not add dependencies without asking.

## Safe without asking

The whole list for `--ship`. Nothing visible changes, and the right value is known.

- Missing meta description, Open Graph tags, canonical, or `lang`, **if** the values follow from existing content. The canonical needs the real domain: ask if it is unknown.
- `width` and `height` on images, `loading="lazy"` below the fold, `fetchpriority="high"` on the LCP image
- `font-display: swap`, missing font weights or styles
- `robots.txt`, `sitemap.xml`, manifest, `theme-color`, `color-scheme`
- Viewport meta tag without a zoom lock
- `autocomplete` and the right `type` on form fields
- `transition: all` replaced by the properties that actually change, if the CSS shows them
- `hyphens: auto` for justified text, a `prefers-reduced-motion` rule, `<noscript>`
- Missing `alt`, or an `alt` that is a file name or "image", rewritten from the context. Decorative images get `alt=""`
- Editor attributes and builder scripts, if they come from the source

## Only with a diff and approval

- Any visible text: headlines, body copy, calls to action, testimonials, link names, 404 page, scaffold title
- **Dead links and buttons.** Ask where they should lead. Do not turn `href="#"` into `href="#top"`: the link would still do nothing useful, and only the finding would disappear.
- Placeholder URLs, email addresses, phone numbers, images: the user has the real ones
- Invented testimonials: suggest removing them. Never write new ones
- Layout: overflow, tap targets, font sizes, alignment, focus styles, reading order
- Fake navigation turned into real links
- Image conversion: ask which tool may be used, quality at least 85 %, default 90 %
- Self-hosting fonts, removing duplicate sections, dependency updates

## Not in the code

**Leaked secret (V5):** first tell the user to revoke the key at the provider and create a new one. It was public and stays compromised. Then move its use to a server function and remove it from the client. Rewriting Git history is the user's decision.

**Host settings** (security headers, HTTPS redirect, compression, caching): detect the host (`vercel.json`, `netlify.toml`, `_headers`, `wrangler.*`, nginx) and show the matching configuration. A CSP can break a page, so suggest `Content-Security-Policy-Report-Only` first.

**Architecture** (server rendering, major upgrades): describe the options and stop.

## After you edit

1. Run the production build. If it fails, repair or undo the change that broke it. Never leave a broken build.
2. Look at every page you changed.
3. Summarise:

```
### Fixes applied
✓ 1  Fixed width removed from nav.main-nav (src/components/Nav.astro)
✓ 3  og:image added (src/layouts/Base.astro)
✗ 4  Needs a host setting, see above
– 6  Waiting for your decision: where should "Get started" lead?
Build: passes
```

4. Offer the re-test. Only a re-test turns "changed" into "fixed".
