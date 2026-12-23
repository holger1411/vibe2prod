# Category 9: Responsiveness

Measured by `scripts/responsive.mjs`, which loads the page at six sizes and saves a full-page screenshot of each. Gates Resp1 and Resp2 in [scoring.md](scoring.md).

| Name | Size | Emulation |
|---|---|---|
| xs | 320 × 568 | phone with touch |
| sm | 375 × 667 | phone with touch |
| md | 768 × 1024 | tablet with touch |
| lg | 1024 × 768 | desktop |
| xl | 1280 × 800 | desktop |
| xxl | 1920 × 1080 | desktop, for the report only, decides no gate |

| Check | Problem | Severity |
|---|---|---|
| `horizontal-overflow` (Resp1) | page can be moved sideways at xs–xl | CRITICAL |
| `tap-target-aa` (Resp2) | target under 24 × 24 px at xs or sm (WCAG 2.5.8) | HIGH |
| `tap-target-aaa` | fewer than 90 % / 50 % of targets reach 44 × 44 px at xs (WCAG 2.5.5) | LOW / MEDIUM |
| `body-font-size` | prose under 16 px up to md. Prose means 15 words or more | MEDIUM |
| `input-font-size` | form field under 16 px up to md, which makes iOS zoom in | HIGH |
| `viewport-zoom-lock` | zoom is locked (WCAG 1.4.4) | HIGH |
| `media-query-coverage` | no media or container query **and** the layout overflows | CRITICAL |
| `img-dimensions` | image without `width` and `height`, which shifts the layout while loading | MEDIUM |
| `srcset-effectiveness` | `srcset` exists, but phone and laptop load the same file | LOW |
| `safe-area-inset` | `viewport-fit=cover` with a fixed bar but no `env(safe-area-inset-*)` | LOW |
| `content-clipping` | text is cut off | MEDIUM |

**Overflow on phones.** `overflow-x: hidden` on `<html>` or `<body>` does not stop phones from swiping sideways. The evidence says so when it applies. Fix the element listed as offender, or hide the overflow on a wrapper element.

**Tap targets that do not count:** invisible ones (skip links, closed menus with `opacity: 0`), links inside a sentence, undersized targets with enough space around them, and native checkboxes and radio buttons at browser size. The first three follow WCAG 2.5.8 and its exceptions, the last its "user agent control" exception. `excluded` shows how many each rule removed. Print both numbers, for example "2 raw → 0 after exceptions (1 skip link, 1 link in a sentence)".

## Matrix for the appendix

One row per check, one column per size, built from `responsive.json`. On a re-test, show the change per cell.

```
                             xs    sm    md    lg    xl    xxl*
Horizontal overflow          ✗     ✓     ✓     ✓     ✓     ✓
Tap targets < 24 px          7     3     0     0     0     0
Prose < 16 px                ✗     ✗     –     –     –     –
Form fields < 16 px          2     2     –     –     –     –
Images without dimensions    0     0     0     0     0     0
Clipped text                 2     1     0     0     0     0
* xxl decides no gate
```
