# Report format

Everything comes from the output of `gates.mjs` (also saved as `<run>/verdict.json`). Copy numbers, do not recompute them.

## A finding

Four lines:

1. **Headline:** colour, plain words, category. 🔴 failed veto or gate, CRITICAL, HIGH · 🟡 MEDIUM, and Lighthouse findings without a severity · ⚪ LOW
2. **Impact:** what it means for visitors or the owner. Left out with `--pro`.
3. **Technical:** measurement, threshold, element, reference.
4. **Fix:** concrete action, then the gate it flips and its points, if any.

```
🔴 Page can be pushed sideways on small phones [Responsiveness]
Visitors with a small phone have to swipe sideways to reach your menu.
Resp1: scrollWidth 360 px at a 320 px viewport. Offender: nav.main-nav, fixed width 360 px. WCAG 1.4.10
→ Replace the fixed width with max-width: 100%. Flips Resp1, +1.5 pts
```

- **One finding per cause.** A gate and a check often report the same thing (AI2 and `aislop/placeholder-urls`, Resp1 and `responsiveness/horizontal-overflow`). Merge them into one finding.
- **Points** only where `points` has a value. Performance findings have none, and neither do gates without a scored check: write what gate they flip.
- **Gate passed, Lighthouse complains:** a gate can be narrower than the Lighthouse audit of the same name. S4 only asks whether a canonical link exists, Lighthouse also checks that it is valid. Say so in the technical line.
- **Impact lines** state what was measured. No invented statistics ("53 % of visitors leave").

## The report

```
## vibe2prod: <url or "local project">
Mode: <remote | local> · <date> · vibe2prod <skill_version>

### 2Prod: 🟡 NOT YET, 81.5 % (22 of 27 gates)
Failed: <id and short name, …>
<every line from twoprod.notes. When the band is lower than the percentage suggests, the reason comes first>

### Readiness Score: 74/100 🟠 Functional, needs work
<one sentence: what pulls it down most>

Performance 13.2/17.3 · Accessibility 15.9/17.3 · … (readiness.categories / readiness.caps)

### Findings

#### Speed
1. …

#### Responsiveness
2. …

### Not measured
<gate or check: reason>. Leave out when everything was measured.

### Notes
<notices worth knowing, at most five>

### Details
<responsiveness matrix, Cat 9> · <stack table, Cat 10, local only>
Raw results: <run>/ · Screenshots: <run>/responsive/
```

Variants of the headline:

- Failed veto: `### 2Prod: 🔴 BLOCKED, <V-id> <what failed>`, without a percentage. The gate results follow as usual.
- `INCOMPLETE`: `### 2Prod: ⚪ INCOMPLETE, only <n> of <m> gates measured`. No percentage and no guess. Say how to get the rest measured.
- Local: "Local 2Prod (code-only)", plus the deferred gates.
- `readiness.total` is `null`: "not enough measured", no number.

## Impact groups

| Group | Contents |
|---|---|
| Speed | Cat 1, compression and caching |
| Responsiveness | Cat 9, text zoom |
| Findability | Cat 3, Cat 4, `hallucinated-meta` |
| Security & Trust | Cat 5, V1, V2, V5, leaked secrets, console errors, 404, vulnerabilities, integrity |
| Trustworthy content | Cat 8: placeholder text, URLs and images, dead controls, fake navigation, invented testimonials |
| Polish | everything else |

Order inside a group: vetos, gates, then severity and points. Skip empty groups. With more than about 20 findings, list the LOW ones in one line each.

## Extra blocks

**Agent readiness** (only with `--agents`): one line per AR item from Cat 11, headed "Report-only, not part of 2Prod or the score".

**Design note** (only with `--design` and two or more signs):

> ℹ️ <n> of 6 common AI-default styling patterns: <list>. None of them is wrong and the score is not affected. They only matter if the site is meant to stand out.

## Before and after

From `previous`:

```
### Compared with run <id>
2Prod: 🟡 NOT YET 81.5 % → 🟢 READY 96.3 %
Fixed: S2, A2 · New: none · Not measured this time: H1
Readiness Score: 74 → 88
Checks fixed: … · Checks new: …
```
