# vibe2prod

[![skills.sh](https://skills.sh/b/holger1411/vibe2prod)](https://skills.sh/holger1411/vibe2prod)

> **AI-generated sites aren't "slop" — they're drafts.** vibe2prod's job is to close the gap between draft and prod, not to shame the author. Every check has a concrete, actionable fix attached, and every fix that touches user-visible copy is proposed (not silently applied).

**vibe2prod** is a Claude Code plugin that audits websites across **10 scored technical categories plus a report-only agent-readiness pass** — performance, accessibility, SEO, HTML quality, security, assets, robustness, AI-slop artifacts, responsiveness (quantitative multi-breakpoint tests), and stack freshness (live npm-registry version checks, never training knowledge) — produces a project-independent **2Prod ship verdict** (READY → BLOCKED) and a **0–100 Readiness Score**, helps you fix what it finds, and re-tests with a before/after comparison.

**Two headline numbers, two questions.** *Can I publish this now?* → 2Prod. *How good is it overall?* → Readiness Score. 2Prod is strict, project-independent, and reproducible across runs (5 vetos + 27 hard binary gates, all hard-coded). Readiness Score is nuanced and weighted. Both ship in every report.

It's built for the vibe-coder era: if you shipped with Lovable, v0, Bolt, Cursor, Claude Code, or any other AI-assisted builder, vibe2prod catches the stuff those tools don't — leftover Lorem ipsum, placeholder images, `example.com` links, fake "John Doe" testimonials, hallucinated OG tags, duplicate hero sections, missing security headers, outdated framework versions, horizontal overflow on small phones, and so on.

## Who it's for

vibe2prod is built to serve two audiences from the same run:

- **Vibe-coders** — you shipped a site with an AI tool and want to know in plain language what's blocking it from being production-ready, without having to learn what LCP, INP, or WCAG 2.5.5 mean.
- **Professional developers** — you want the exact measurement, the threshold, the reference URL, and a diff-able audit you can rerun across branches and CI.

The report is layered so both get what they need from the same output: plain-language impact on top, technical detail underneath, a full raw-tool appendix at the bottom.

## What's explicitly not included

vibe2prod does **not** make legal claims. It does not check "is your Impressum present", "do you have a GDPR-compliant cookie banner", "are you CCPA-compliant". Those questions depend on business-model and jurisdiction context that a static audit cannot reliably infer, and getting them wrong does real harm. If your site needs a compliance review, talk to a lawyer. vibe2prod stays on technical ground.

## Features

- **2Prod verdict** — a project-independent ship/no-ship traffic light (🟢 READY · 🟢 Light Green · 🟡 NOT YET · 🟠 NEEDS WORK · 🔴 BLOCKED) computed from 5 hard vetos (HTTPS, site loads, title, viewport, no leaked secrets — including AI-provider keys like OpenAI/Anthropic/OpenRouter, Supabase service-role keys, and publicly reachable `.env` or `.git/` files; the public-by-design Supabase anon key is recognised and never blocks) plus 27 hard binary gates with fixed thresholds. Reproducible across runs (identical inputs give the same band barring metrics sitting exactly on a threshold). Includes the Googlebot 2 MB indexing-limit gate and a READY-band guard for mobile horizontal overflow.
- **Dual mode** — audit a live URL or your local project. In local mode, vibe2prod builds your project in prod mode, starts the prod server locally (never the dev server, because dev bundles produce misleading Lighthouse scores), audits (security-header gates Sec1–Sec3 and compression R3 are deferred to the live URL), and cleans up.
- **Framework-aware local builds** — Vite, Next.js, Astro, SvelteKit, Nuxt, Remix, and plain static HTML all handled out of the box.
- **Readiness Score (0–100)** — a nuanced second headline, weighted across the 10 scored categories, each with a fixed, published check list so the same site always gets the same score. Each finding shows how many points fixing it is worth.
- **Measured by code where it matters** — the checks that decide a gate and are easy to get subtly wrong (multi-breakpoint responsiveness with the WCAG 2.5.8 exceptions, the leaked-secret scan) and the 2Prod/Readiness arithmetic itself run as bundled, tested scripts instead of improvised code, so the same site gets the same verdict.
- **Reproducible Performance** — Lighthouse runs 3× per audit, median feeds both 2Prod gates and the Readiness Score. No more ±5-point jitter between runs.
- **Dual-audience report** — every finding is rendered in four lines: traffic-light headline, plain-language impact, technical detail with metric + reference URL, and a concrete fix. Vibe-coders can stop reading after line 2; pros skip straight to lines 3–4.
- **Impact grouping** — issues are organized by what users actually notice: Speed, Responsiveness, Findability, Security & Trust, Polish. The technical category label stays on every finding for pros.
- **Quantitative responsiveness** — 6-breakpoint Playwright measurements (320 / 375 / 768 / 1024 / 1280 / 1920 px) produce a diff-able matrix, not a vibe. Counting checks apply shared exclusion rules (visually-hidden elements, WCAG 2.5.8 inline targets, prose-only font sizing) and always print raw-vs-filtered counts, so a filter can never be mistaken for a check that stopped working. The 1920 px ultra-wide breakpoint is report-only; the 2Prod gates stay on the canonical five.
- **Live stack-freshness check** — queries the npm registry and the official Node.js release schedule directly, using the exact versions from your lockfile. Also checks every lockfile entry against OSV.dev for known vulnerabilities (e.g. React2Shell) and flags hallucinated or freshly squatted dependencies ("slopsquatting"). Training data is 3–9 months stale and vibe2prod refuses to fall back on it.
- **AI-slop detection** — Lorem ipsum, placeholder images (`picsum.photos`, `via.placeholder.com`), broken anchors (`#`, `example.com`), fake JS navigation (`<div onClick>` instead of real links), fake testimonials, hallucinated meta tags, scaffold leftovers (`Vite + React + TS` titles, `Create Next App` descriptions, v0 `placeholder.svg` assets, Lovable tagging attributes and badges), duplicate hero sections, and **alt-text quality** (`alt="hero-2.jpg"`, `alt="image"`, one alt reused across every image — axe and Lighthouse only check that `alt` exists, never whether it says anything).
- **Interaction hygiene** — checks derived from Vercel's [web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines): visible focus rings (no `outline: none` without `:focus-visible` replacement), form `autocomplete`/`type`/`inputmode`, paste blocking, `transition: all`, `theme-color` and `color-scheme`.
- **Zoom & focus hygiene** — 200 % text zoom (WCAG 1.4.4: overflow, clipped text, overlapping controls at doubled text size — a different failure mode than a narrow viewport), focus obscured by sticky headers and cookie banners (WCAG 2.4.11), DOM-vs-visual reading-order inversions (WCAG 1.3.2), and generic or inconsistent link names (`click here`, one name on two different targets, label-in-name mismatches).
- **Agent readiness (report-only)** — `llms.txt` presence and well-formedness, content visible without JavaScript, agent-recoverable 404s, identity structured data, Markdown content negotiation, WebMCP annotations, plus a neutral note on which AI crawlers `robots.txt` blocks. **Never gated, never scored** — the specs are young and still moving, and a missing `llms.txt` has never stopped anyone from publishing. Optionally passes through Google's experimental Lighthouse `agentic-browsing` category when Lighthouse ≥ 13.3 is installed.
- **Typography & readability hygiene** — fake bold/italic detection (font weights the browser synthesizes because they were never loaded), font-family sprawl, centered long-form text, justified text without hyphenation.
- **Design-tell note (informational)** — if the site combines 2+ common AI-default styling patterns (Inter/Roboto as primary font, cyan-on-dark palette, purple-to-blue gradients, identical card grids, everything centered, decorative glassmorphism), the report appends a neutral heads-up. **None of these is wrong** and the score is never affected — it's purely a "visitors may read this as AI-made" signal for sites that want to look distinct.
- **Works with any coding agent** — native Claude Code flow (audit → fix → re-test) plus a `fix-me.md` export that hands the remaining work to Cursor, Lovable, v0, or a developer with copy-paste-ready diffs and verification steps.
- **No aggressive image compression** — vibe2prod never recommends below 85 % quality. Real wins come from the right format (WebP/AVIF) and correct responsive sizes.

## Installation

### Option A — skills CLI (fastest)

Installs the skill straight into your agent (Claude Code, Codex, Cursor, ...):

```bash
# project-level
npx skills add holger1411/vibe2prod

# or user-level, available in every project
npx skills add holger1411/vibe2prod -g
```

### Option B — Claude Code plugin

The plugin version also registers the `/vibe2prod` slash command. Install it from this repo's local marketplace:

```bash
# 1. Clone the repo
git clone https://github.com/holger1411/vibe2prod.git
cd vibe2prod

# 2. Add the local marketplace in Claude Code
claude plugin marketplace add ./

# 3. Install the plugin
claude plugin install vibe2prod@vibe2prod
```

### Dependencies

vibe2prod shells out to a few tools. Install whichever you don't already have:

```bash
npm install -g lighthouse
npm install -g @axe-core/cli

# runtime for vibe2prod's bundled measurement scripts (Playwright + Chromium)
npm install --prefix ~/.cache/vibe2prod/runtime playwright @axe-core/playwright
~/.cache/vibe2prod/runtime/node_modules/.bin/playwright install chromium
```

The runtime lives outside the skill folder so plugin updates don't wipe it; set `VIBE2PROD_RUNTIME` to put it elsewhere. vibe2prod checks it on every run and tells you exactly what's missing.

Lighthouse 13 needs **Node ≥ 22.19**. `curl` and `jq` are expected to be present (`curl` ships with macOS and most Linux distros; `jq` via `brew install jq` / `apt install jq`).

Optional: set `PAGESPEED_API_KEY` to also run PageSpeed Insights against public URLs.

```bash
export PAGESPEED_API_KEY="your_key_here"
```

## Usage

### Audit a live URL

```
/vibe2prod https://example.com
```

### Audit your local project

Run `/vibe2prod` with no URL inside any project directory. vibe2prod will:

1. Detect the framework from your `package.json` (or serve static HTML if there's no build step) and the package manager from your lockfile (npm, pnpm, yarn, bun).
2. Run the **production** build (`npm run build` or the pnpm/yarn/bun equivalent).
3. Start the prod server (`npm run preview`, `npm start`, or `npx serve`) on a free port.
4. Audit against that local prod URL.
5. Shut the server down when the audit finishes.

```
/vibe2prod
```

### Mode flags

All flags are optional and combinable:

- `/vibe2prod --ship` — autopilot. Skip the issue picker, auto-fix every unambiguously safe issue, re-test, emit `fix-me.md` with the residual work.
- `/vibe2prod --export` — always write `fix-me.md` alongside the report so you can hand the work to another coding agent.
- `/vibe2prod --pro` — drop the plain-language impact line from each finding. For senior devs who want technical-only output. Readiness Score and technical appendix stay.

Combinations are valid: `/vibe2prod --ship --export`, `/vibe2prod --pro`, `/vibe2prod https://example.com --export`, etc.

## Example output (default mode)

```
## vibe2prod audit: https://example.com
Mode: remote | Date: 2026-04-25

### 2Prod: 🟡 NOT YET — 74.1% (20/27 gates passed)
Failed gates: P2 (LCP), Resp1 (xs overflow), AI1 (Lorem ipsum), H1 (HTML errors), Sec2, Sec3 (security headers), R4 (broken sub-resources)
(Capped at NOT YET regardless of %: Resp1 horizontal overflow.)

### Readiness Score: 62/100 🟠 "Functional, but not production-grade yet"
Pulled down by slow hero loading, a broken mobile header, and leftover placeholder copy in the pricing section.

### Category scores
Performance 11/17 | Accessibility 14/17 | Responsiveness 8/17 | Security 8/12 | SEO & Meta 10/12 | AI-Slop 5/8 | Robustness 5/7 | Assets 3/5 | HTML Quality 3/3 | Stack Freshness 2/2

### Issues by impact

#### Speed
 1. 🔴 Site feels slow [Performance]
    Your hero image takes 3.2 s to appear. Visitors typically bounce around 3 s.
    LCP 3.2 s (Core Web Vitals "Poor", target < 2.5 s). LCP element: <img class="hero"> 890 KB, no fetchpriority="high", no Brotli. Ref: https://web.dev/lcp
    → Add fetchpriority="high" to hero img, serve as WebP at 90% quality, enable Brotli at hosting layer. Fix → +5.7 pts

#### Responsiveness
 2. 🔴 Header breaks on small phones [Responsiveness]
    On iPhone SE (320 px wide), your menu extends 40 px past the screen edge — visitors have to scroll sideways to see it.
    Horizontal overflow at xs: scrollWidth 360 / clientWidth 320. Offending element: <nav class="main-nav"> with fixed width: 360px. WCAG 1.4.10 Reflow.
    → Replace fixed width on .main-nav with max-width: 100%. Fix → +4.2 pts

#### Polish
 3. 🟡 Placeholder text in pricing [AI-Slop]
    Your "Enterprise" tier still says "Lorem ipsum dolor sit amet" instead of what the plan actually includes.
    Lorem ipsum detected in <section id="pricing"> > .tier-enterprise > p. Severity MEDIUM (visible body text, not hero).
    → Replace with real plan description. I can propose a draft for your approval. Fix → +2.0 pts

...

### Agent readiness (Cat 11)
Report-only — not part of 2Prod or the Readiness Score.
AR1 llms.txt missing · AR2 n/a · AR3 content without JS ✓ (h1, 2,140 chars) ·
AR4 404 recovery links ✗ · AR5 identity JSON-LD 2/4 · AR6 absent · AR7 absent
AI-crawler policy: robots.txt disallows GPTBot, ClaudeBot — a business decision, not a defect.

### Technical Appendix
[Responsiveness matrix, Stack Freshness table, raw tool output paths, run journal]
```

After the report:

```
> Fix 1-3
```

vibe2prod auto-applies what it can (meta tags, image format conversion, `loading="lazy"`, font self-hosting, attribute additions — always with your approval for visible copy), and prints step-by-step manual instructions for hosting-layer changes (security headers, HTTPS, caching).

Then run it again to see the diff:

```
> Test again
```

## The audit categories

1. **Performance** (weight 17) — Lighthouse + optional PageSpeed Insights. Core Web Vitals (LCP, INP, CLS), render blocking, compression.
2. **Accessibility** (weight 17) — Lighthouse a11y + axe-core. Color contrast, alt-text presence, ARIA, keyboard, touch targets, focus management. (Alt-text *quality*, focus obscuring, reading order, and link names are measured in Cat 8 and Cat 7 respectively, so nothing is counted twice against this Lighthouse score.)
3. **Responsiveness** (weight 17) — quantitative multi-breakpoint tests (320 / 375 / 768 / 1024 / 1280 px, plus a report-only 1920 px ultra-wide pass) via Playwright. Horizontal overflow, tap-target size (WCAG 2.5.5 + 2.5.8, with the inline and visually-hidden exceptions applied so skip links and mid-sentence links don't register as failures), prose font-sizes, viewport meta, media-query coverage, `<img>` w/h attrs, `srcset` effectiveness, safe-area insets, content clipping. Output is a matrix, not a vibe.
4. **Security** (weight 12) — HTTPS, HSTS, CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, cookie flags, mixed content, publicly downloadable source maps.
5. **SEO & Meta** (weight 12) — title/description lengths, Open Graph tags, Twitter cards, canonical, JSON-LD, sitemap, robots.
6. **AI-Slop Detection** (weight 8) — vibe2prod's signature check. Placeholder content (Lorem ipsum, "Your text here", "TODO"), broken anchors (`#`, `example.com`, `yoursite.com`), fake JS navigation (`<div onClick>` instead of real `<a>` links), placeholder images (`via.placeholder.com`, `picsum.photos`), fake testimonials ("John Doe"), stock-logo walls without attribution, hallucinated meta tags, scaffold and builder leftovers, duplicate hero sections, leaked secrets (the V5 scan), and alt-text quality (filename-style `alt`, generic `alt="image"`, one alt reused across every image, "image of …" prefixes).
7. **Robustness** (weight 7) — console errors, compression (gzip/brotli), caching headers, `prefers-reduced-motion`, `prefers-color-scheme`, viewport meta, custom 404, noscript fallback, plus interaction hygiene (visible focus rings, form `autocomplete`/`type`/`inputmode`, paste blocking, `transition: all`, `color-scheme`), readability hygiene (centered long-form text, justified text without hyphenation), and zoom & focus hygiene (200 % text zoom per WCAG 1.4.4, focus obscured per WCAG 2.4.11, reading order per WCAG 1.3.2, generic and inconsistent link names per WCAG 2.4.4 / 2.5.3).
8. **Assets** (weight 5) — image formats (WebP/AVIF), responsive `srcset`, font loading, fake bold/italic detection, font-family sprawl, favicons, manifest, `theme-color`, broken links.
9. **HTML Quality** (weight 3) — W3C Nu Validator, with its messages split into HTML errors, CSS vocabulary complaints, and other CSS messages. Only genuine HTML errors gate: the validator's CSS property database lags shipped browser CSS, and a page using a modern property should not fail an *HTML* validity gate for it.
10. **Stack Freshness** (weight 2) — live version check against the npm registry (never training knowledge). Detects outdated meta-frameworks, base frameworks, styling libs, build tools, TypeScript, and Node runtime against the current LTS schedule, plus known vulnerabilities (OSV.dev) and dependency integrity (non-existent or suspiciously new packages). Installed versions come from the lockfile, not the `package.json` range; Node support is checked against the official release schedule. Migration-guide URLs are fetched live via a docs MCP such as Context7.

11. **Agent Readiness** (report-only, weight 0) — how legible the site is to assistant browsing, LLM answer engines, and MCP-driven automation: `llms.txt` presence and well-formedness, content present without JavaScript, agent-recoverable 404 pages, identity JSON-LD completeness, Markdown content negotiation, WebMCP annotations. Plus a neutral, never-scored note on which AI crawlers `robots.txt` disallows — blocking them is a business decision, not a defect.

Weights sum to 100 → the Readiness Score. Stack Freshness runs in local-project mode only; in remote-URL mode its 2 points are redistributed across the other 9 categories so the score still totals 100.

**Why Agent Readiness carries weight 0.** It is deliberately outside both headline numbers. 2Prod answers "can I publish this now?" and a missing `llms.txt` is not a ship blocker; adding Cat 11 to the Readiness Score would make every previously recorded score incomparable and would penalise sites that deliberately skip agent optimisation. Same precedent as the report-only 1920 px breakpoint and the informational design-tell note.

## Philosophy

**Plain language plus technical rigor, not one or the other.** The report serves both a vibe-coder and a senior developer. A single finding carries the headline for the former, the measurement and reference for the latter, and a concrete fix for both.

**Live lookups over training data.** vibe2prod never answers "is this framework version current" from memory. It queries the npm registry and the Node.js release schedule on every run. If the network is down, it says so — it does not guess.

**No aggressive compression.** Some tools happily recommend cranking JPEG quality to 60 %. vibe2prod won't go below 85 % and defaults to 90 %. The real wins are format (WebP/AVIF), responsive `srcset`, and correct loading priority — not quality reduction.

**Auto-detect over configuration.** vibe2prod tries hard to do the right thing without flags — detecting your framework, your server port, your stack. Flags exist for when it gets it wrong, or when you want a different mode (`--ship`, `--export`, `--pro`).

## Development

```bash
npm test      # unit tests for the scoring/secret/tap-target logic + integration tests against evals/fixtures/
npm run eval  # claude plugin eval: skill triggering (EN/DE), no false triggers, no fabricated verdicts
```

The integration tests need the script runtime above and skip without it. The eval sandbox cannot run `node` or Lighthouse, so the evals test the model's behavior and `npm test` tests the measurements.

Layout: `skills/vibe2prod/SKILL.md` is the core (flow, gates, scoring); `references/` holds one file per audit category plus the report, fix, and fix-me.md templates; `scripts/` holds the measurement scripts and the gate calculator.

## Contributing

Issues and PRs welcome. If vibe2prod misses an AI-slop pattern you keep seeing, open an issue with an example — those are the highest-signal contributions. Same for frameworks that don't detect correctly in Local Project Mode.

## License

MIT © Holger Koenemann. See [LICENSE](./LICENSE).
