# vibe2prod

[![skills.sh](https://skills.sh/b/holger1411/vibe2prod)](https://skills.sh/holger1411/vibe2prod)

> **AI-generated sites aren't "slop" — they're drafts.** vibe2prod's job is to close the gap between draft and prod, not to shame the author. Every check has a concrete, actionable fix attached, and every fix that touches user-visible copy is proposed (not silently applied).

**vibe2prod** is a skill for Claude Code, Codex, and other coding agents that audits websites across **10 scored technical categories** — performance, accessibility, SEO, HTML quality, security, assets, robustness, AI-slop artifacts, responsiveness (quantitative multi-breakpoint tests), and stack freshness (live npm-registry version checks, never training knowledge) — produces a project-independent **2Prod ship verdict** (READY → BLOCKED) and a **0–100 Readiness Score**, helps you fix what it finds, and re-tests with a before/after comparison.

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

- **2Prod verdict**: a ship/no-ship traffic light (🟢 READY · 🟢 Light Green · 🟡 NOT YET · 🟠 NEEDS WORK · 🔴 BLOCKED) from 5 vetos and 27 pass/fail gates with fixed thresholds, the same for every site. No green light for a page that scrolls sideways on phones, has critical accessibility violations, broken resources, placeholder text, or a wrong 404 status, whatever the percentage says. If too much could not be measured, the verdict is INCOMPLETE instead of a guess.
- **Readiness Score (0–100)**: how good the site is overall, weighted across 10 categories. Every scored check shows what fixing it is worth. Performance findings show no points, because nobody can predict them honestly.
- **Scripts measure, the model explains**: one command takes every measurement and computes the verdict. The model only judges what needs a reader, such as whether a text is a leftover, and cannot change a measured result.
- **Live URL or local project**: locally, vibe2prod builds your project for production, serves it, audits it, and stops the server again. Works with Vite, Next.js, Astro, SvelteKit, Nuxt, Remix, and plain HTML.
- **Leaked secrets**: keys of AI providers, Stripe, Supabase, GitHub, AWS, and others in the page, in lazily loaded scripts, in source maps, and in the build output, plus reachable `.env` and `.git` files. Keys that are meant to be public do not raise an alarm. Secret values are never printed.
- **AI-slop detection**: Lorem ipsum, placeholder images and links, buttons that do nothing, invented testimonials, scaffold titles such as "Vite + React + TS", builder leftovers, alt texts such as "hero-2.jpg".
- **Responsiveness in numbers**: six screen sizes from 320 to 1920 px with screenshots, sideways scrolling, tap targets including the WCAG 2.5.8 exceptions, font sizes, clipped text.
- **Keyboard and zoom**: visible focus, focus hidden behind sticky headers, 200 % text size, reading order, link names, form autocomplete, paste blocking.
- **Stack check** (local): current versions from the npm registry, known vulnerabilities from OSV.dev for every lockfile entry, invented package names, Node support. Always looked up live, never from the model's memory.
- **Report for two audiences**: plain language first, measurement and reference below it, then a concrete fix.
- **Fixes with judgement**: safe technical fixes directly, anything visible only after your approval. The production build has to pass afterwards.
- **Hand-off**: `fix-me.md` passes the remaining work to Cursor, Lovable, v0, or a developer.
- **On request**: agent readiness (`--agents`), a neutral design note (`--design`), a quick look at up to ten more pages, and a check of which Supabase tables anyone can read in your own project.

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

You need **Node 22.19 or newer**. Everything else goes into one folder outside the skill, so that updates do not remove it:

```bash
npm install --prefix ~/.cache/vibe2prod/runtime playwright @axe-core/playwright lighthouse
~/.cache/vibe2prod/runtime/node_modules/.bin/playwright install chromium
```

`VIBE2PROD_RUNTIME` chooses another folder. vibe2prod checks the installation on every run and says exactly what is missing.

Optional environment variables:

- `PAGESPEED_API_KEY` adds real-user data for live URLs, including INP.
- `VIBE2PROD_NU_URL` uses your own W3C validator instead of the public one.

### Codex, Gemini, and other agents

- **Codex:** call the skill explicitly with `$vibe2prod` or through `/skills`. Codex does not show skill descriptions to the model by default, so it may not pick the skill on its own.
- **Sandboxes:** the audit starts headless Chromium and opens a local port, which the Codex and Gemini sandboxes block. Approve the audit command to run outside the sandbox when asked. vibe2prod recognises the block and does not ask you to reinstall anything.

### What leaves your machine

- Live URLs: the page's HTML goes to the W3C validator.
- Local projects: package names and versions go to npm and OSV.dev. Your HTML goes to the W3C validator only if you agree.
- With `PAGESPEED_API_KEY`: the live URL goes to Google.

## Usage

### Audit a live URL

```
/vibe2prod https://example.com
```

### Audit your local project

Run `/vibe2prod` with no URL inside any project directory. vibe2prod will:

1. Detect the framework from your `package.json` (or serve static HTML if there's no build step) and the package manager from your lockfile (npm, pnpm, yarn, bun).
2. Run the **production** build (`npm run build` or the pnpm/yarn/bun equivalent).
3. Serve the result: static output through a built-in server, everything else with your own start command.
4. Audit against that local prod URL.
5. Shut the server down when the audit finishes.

```
/vibe2prod
```

### Mode flags

All flags are optional and combinable:

- `/vibe2prod --ship` — autopilot. Skip the issue picker, fix everything that is safe without asking, re-test, emit `fix-me.md` with the residual work.
- `/vibe2prod --export` — always write `fix-me.md` alongside the report so you can hand the work to another coding agent.
- `/vibe2prod --agents` — add the report-only agent-readiness pass.
- `/vibe2prod --design` — add the informational design note.
- `/vibe2prod --pro` — drop the plain-language impact line from each finding. For senior devs who want technical-only output. Readiness Score and technical appendix stay.

Combinations are valid: `/vibe2prod --ship --export`, `/vibe2prod --pro`, `/vibe2prod https://example.com --export`, etc.

## Example output (default mode)

```
## vibe2prod: https://example.com
Mode: remote · 2026-12-23 · vibe2prod 1.0.0

### 2Prod: 🟡 NOT YET, 77.8 % (21 of 27 gates)
Failed: S2 description length, H1 HTML validity, Sec2 nosniff, Sec3 Referrer-Policy, Resp1 horizontal overflow, AI1 placeholder text

### Readiness Score: 78/100 🟡 Solid, with rough edges
Pulled down by missing security headers and a header that is too wide for small phones.

### Findings

#### Responsiveness
1. 🔴 Page can be pushed sideways on small phones [Responsiveness]
   Visitors with a small phone have to swipe sideways to reach your menu.
   Resp1: scrollWidth 360 px at a 320 px viewport. Offender: nav.main-nav, fixed width 360 px. WCAG 1.4.10
   → Replace the fixed width with max-width: 100%. Flips Resp1, +1.6 pts

#### Polish
2. 🔴 Placeholder text in the pricing section [AI-Slop]
   Your "Enterprise" plan says "Lorem ipsum dolor sit amet" instead of what it includes.
   AI1: match in #pricing .tier-enterprise p
   → Needs your real plan description. I can draft one for approval. Flips AI1, +0.4 pts
...
```

After the report:

```
> Fix 1-3
```

vibe2prod applies safe technical fixes, shows a diff for anything visible, and explains the settings only your host can change.

Then run it again to see the diff:

```
> Test again
```

## The audit categories

| Category | Weight | What it covers |
|---|---|---|
| Performance | 17 | Lighthouse, median of three runs: score, LCP, CLS, TBT |
| Accessibility | 17 | axe-core and Lighthouse |
| Responsiveness | 17 | six screen sizes, tap targets, font sizes, clipped text |
| Security | 12 | HTTPS, security headers, cookies, mixed content, source maps |
| SEO & Meta | 12 | Lighthouse, title, description, Open Graph, canonical, sitemap, robots |
| AI-Slop | 8 | placeholders, dead controls, fake content, leftovers, secrets |
| Robustness | 7 | console errors, 404, caching, focus, zoom, forms |
| Assets | 5 | image formats and sizes, fonts, icons, broken links |
| HTML Quality | 3 | W3C validator, page structure |
| Stack Freshness | 2 | versions, vulnerabilities, package integrity (local only) |

Exact gates, thresholds, and formulas: [scoring.md](skills/vibe2prod/references/scoring.md). vibe2prod judges the page you give it, not the whole site.

## Philosophy

**Plain language plus technical rigor, not one or the other.** The report serves both a vibe-coder and a senior developer. A single finding carries the headline for the former, the measurement and reference for the latter, and a concrete fix for both.

**Live lookups over training data.** vibe2prod never answers "is this framework version current" from memory. It queries the npm registry and the Node.js release schedule on every run. If the network is down, it says so — it does not guess.

**No aggressive compression.** Some tools happily recommend cranking JPEG quality to 60 %. vibe2prod won't go below 85 % and defaults to 90 %. The real wins are format (WebP/AVIF), responsive `srcset`, and correct loading priority — not quality reduction.

**Auto-detect over configuration.** vibe2prod tries hard to do the right thing without flags — detecting your framework, your server port, your stack. Flags exist for when it gets it wrong, or when you want a different mode (`--ship`, `--export`, `--pro`).

## Development

```bash
npm test      # rules and scoring, plus the scripts against the fixture sites
npm run eval  # model behaviour: triggers in English and German, no invented verdicts
```

The browser tests need the runtime above and are skipped without it. The eval sandbox cannot run the scripts, so evals test the model's behaviour and `npm test` tests the measurements.

`skills/vibe2prod/SKILL.md` is the flow, `references/` explains every rule, `scripts/` measures.

## Upgrading from 0.9

- Results are not comparable with 0.9: several gates measure more precisely, and the green bands are stricter. vibe2prod says so instead of showing a difference.
- `@axe-core/cli`, `curl`, and `jq` are no longer needed. Lighthouse can live in the runtime folder. Run the install command above once to add it.
- Agent readiness and the design note only appear with `--agents` and `--design`.

## Contributing

Issues and PRs welcome. If vibe2prod misses an AI-slop pattern you keep seeing, open an issue with an example — those are the highest-signal contributions. Same for frameworks that don't detect correctly in Local Project Mode.

## License

MIT © Holger Koenemann. See [LICENSE](./LICENSE).
