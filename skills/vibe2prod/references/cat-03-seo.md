# Category 3: SEO & Meta

Gates V3, A3, S1–S6 by `scripts/page-audit.mjs`, conditions in [scoring.md](scoring.md). The score is the Lighthouse SEO score × 12.

- Open Graph tags, canonical, and description are read from the **raw HTML**. Link previews and many crawlers never run scripts, so tags added by JavaScript do not count.
- Title length is read from the rendered page.
- A single-page app often answers `/robots.txt` and `/sitemap.xml` with its app shell and status 200. That is not a sitemap, so S5 checks the content as well.
- S5 follows `Sitemap:` lines in `robots.txt`, on the same site only.

**Hints without score or gate** (`seo_hints`): description under 120 characters, missing `og:url`, `og:type`, or `twitter:card`, no JSON-LD. Mention them briefly.
