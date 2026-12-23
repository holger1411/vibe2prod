# Category 8: AI-Slop

Leftovers that AI builders produce and nobody reviewed. It is about **unfinished** things, not about taste.

Checks marked "you decide" come back as candidates with a question. Answer them in `judgement.json`.

## 8.1 Placeholder text: `placeholder-text`, AI1 (you decide)

Candidates: Lorem ipsum, "Your text here", "[Company Name]", a visible `TODO:`, "Coming soon", "Acme Inc".

- **HIGH** in a headline, hero, or main call to action, **MEDIUM** elsewhere.
- `null` when the text only *talks about* placeholders, when a "coming soon" is meant, or when the company really has that name. Test: would the page look unfinished to a visitor?

## 8.2 Links and controls

- `placeholder-urls`, AI2: `example.com`, `yoursite.com`, `localhost`, `you@yoursite.com`, `+1 555 555 5555`. HIGH, in the footer MEDIUM.
- `dead-controls` (you decide): links with `href="#"`, links to a missing section, buttons without a handler, forms without a target. The scan sees listeners on the element and handlers of React, Vue, and Svelte. It can miss a handler attached to the whole page, so check the source or try the control. HIGH for a main call to action, navigation, or form, MEDIUM elsewhere.
- `fake-navigation` (you decide): a `<div>` or `<span>` that navigates by script. It breaks opening in a new tab, keyboard use, and crawling. HIGH in the main navigation, MEDIUM elsewhere, `null` for toggles and sliders.

`href="#"` does **not** fail AI2. Whether it is a defect depends on what the click does.

## 8.3 Images and social proof

- `placeholder-images`, AI3: placeholder services (`picsum.photos`, `placehold.co` …), empty sources, `placeholder.svg`, template images from create-next-app. HIGH.
- `fake-social-proof` (you decide): testimonials by "John Doe" or "Sarah Johnson, CEO at Company", "trusted by" without any source. HIGH for invented testimonials, MEDIUM for claims without a source. A name alone proves nothing. Ask the user when unsure.
- `alt-text-quality`: axe only checks that `alt` exists. File name, "image", or one alt on three or more different images is MEDIUM. "Image of …" or a copy of the text next to it is LOW.

## 8.4 Meta tags, builder leftovers, duplicates

- `hallucinated-meta`: preview image that does not load, `og:url` or canonical on another host, several canonicals (HIGH), contradictory or broken JSON-LD (MEDIUM). If the canonical points to the user's real domain because a preview URL is being audited, say so instead of calling it a defect.
- `builder-leftovers`: "Vite + React + TS", "Create Next App", or "Lovable Generated Project" as title or description (HIGH), author or preview image of the builder (MEDIUM), default favicon, editor attributes, builder badge (LOW). A badge can be intended: "remove if not intended".
- `duplicate-sections`: two sections with at least 80 % the same words. MEDIUM.

## 8.5 Leaked secrets: `leaked-secrets`, V5

`scripts/secret-scan.mjs` searches the rendered page, every loaded script, lazy chunks those scripts refer to, public source maps, and in local mode the whole client build output.

**Fails V5:**
- secret keys of Stripe, OpenAI, Anthropic, OpenRouter, Groq, xAI, Perplexity, Hugging Face, Replicate, Supabase, GitHub, Slack, SendGrid, and AWS, private key blocks, and Supabase `service_role` tokens
- a reachable `.env` or `.git`, judged by content because single-page apps answer every path with 200

If part of the scan was not possible (file or script unreadable, too large, too many), a clean result is inconclusive and `problems` names the gap.

**Public by design, never V5:** Stripe `pk_…`, Supabase `sb_publishable_…` and the `anon` token. For the anon key, point out that the data is only as safe as the Row Level Security policies, and offer `rls-check.mjs`.

**Scored, not V5:** Google API keys (MEDIUM, HIGH when sent to an AI endpoint), variables such as `NEXT_PUBLIC_…_SECRET` that frameworks copy into the page (HIGH), a root `.env` in a project served without a build step (MEDIUM).

**`review`** holds values that look like stand-ins or unknown tokens. They do not count. Look at them and tell the user when one seems real.

A leaked key must be **revoked and replaced** at the provider. Removing it from the code is not enough, because it was public. Say this first, before any code change.

## Design note: only with `--design`

Not a defect, no severity, no points, never in `fix-me.md`. Look at the screenshots and styles for: Inter, Roboto, or a system font as the only typeface · dark background with neon accents · purple-to-blue gradients · three or more identical icon cards · everything centred · decorative glass effects. With two or more, add the note from [report-format.md](report-format.md). All of these are legitimate choices. They only matter if the site wants to stand out.
