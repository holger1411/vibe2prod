# fix-me.md

A brief for another coding agent or a developer. Write it when the user asks, with `--export`, and at the end of `--ship`. Location: project root, or the current directory for a live URL. Ask before overwriting a `fix-me.md` that vibe2prod did not write.

## Template

````markdown
# Remaining fixes for production

Audited with vibe2prod <version> on <YYYY-MM-DD>
Target: <url or "local project">
2Prod: <band>, <pct> % (<passed> of <denominator> gates) · Failed: <ids> · Deferred: <ids> · Not measured: <ids>
Readiness Score: <n>/100

## Project

- Framework: <name and version>
- Build: `<command>` · Serve: `<command>`

## How to work through this

Go in order. Items that flip a 2Prod gate come first. After each item, run its check, then the production build. Do not change visible text without asking the owner.

## Fixes

### 1. <title>

**Flips:** <gate, or "no gate"> · **Severity:** <level> · **Points:** <+n.n, or leave out>
**Where:** <path from the project root:line, or URL and selector>
**What:** <one sentence in plain words>
**Measured:** <value, threshold, reference>

**Change:**
```diff
- <old>
+ <new>
```

**Check:** <one command or one thing to look at>

## Needs a decision by the owner

<dead links, real contact details, testimonials, copy>

## Host settings

<headers, compression, HTTPS, for the detected host>

## Afterwards

Run the audit again: `/vibe2prod <same target>`. If every item above is done, 2Prod should be at about <pct> % (<band>).
````

## Rules

- Order: vetos, then gates, then points per effort. Major upgrades last.
- A literal diff when file and change are known, otherwise precise instructions.
- Paths from the project root. No absolute paths from this machine, no secret values.
- **Expected 2Prod:** `(passed + flipped) / denominator`, then the band from scoring.md including the caps. Without a flipped cap gate the band stays at NOT YET. Give no expected Readiness Score: performance changes cannot be predicted.
- Link migration guides, do not paraphrase them.
- Leave out what the user chose to skip, and never include design notes or crawler policy. Cat 11 items only when requested, in their own section without severity and points.
