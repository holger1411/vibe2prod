# Category 7: Robustness

Gates V1 and R1–R4 in [scoring.md](scoring.md). Everything here is measured in the rendered page at 1280 × 800.

| Check | Problem | Severity |
|---|---|---|
| `console-errors` (R1) | the page's own scripts log errors | HIGH |
| `compression` (R3) | HTML not compressed | MEDIUM |
| `caching-headers` | own scripts, styles, fonts, or images without `Cache-Control` and `ETag` | MEDIUM |
| `viewport-meta` | no `width=device-width` | HIGH |
| `custom-404` | wrong status / 404 page without a link back | MEDIUM / LOW |
| `noscript` | page is nearly empty without JavaScript and does not say so | LOW |
| `reduced-motion` | animations without a `prefers-reduced-motion` rule | LOW |
| `transition-all` | `transition: all` | LOW |
| `color-scheme` | dark theme without `color-scheme` | LOW |
| `focus-visibility` | focusing an element changes nothing visible (WCAG 2.4.7) | HIGH |
| `focus-obscured` | focused element is completely covered, usually by a sticky header or banner (WCAG 2.4.11) | HIGH |
| `text-zoom` | at 200 % text size the page scrolls sideways / text is cut off or controls overlap (WCAG 1.4.4) | HIGH / MEDIUM |
| `form-autocomplete` | name, email, phone, or address field without `autocomplete`, or with `type="text"` where a specific type exists (WCAG 1.3.5) | MEDIUM |
| `paste-blocking` | field rejects pasted text, which breaks password managers | MEDIUM |
| `reading-order` | CSS `order` or `*-reverse` shows content in a different order than the HTML (WCAG 1.3.2) | MEDIUM |
| `link-names` | "click here", one name for different targets, or an `aria-label` that lacks the visible text (WCAG 2.4.4, 2.5.3) | MEDIUM |
| `centered-text` | centred paragraphs over 40 words: some / most | LOW / MEDIUM |
| `justified-text` | justified text without hyphenation | LOW |

How the less obvious ones work:

- **Focus:** the audit tabs through up to 60 elements and compares styles before and after focus. Suspects are confirmed with two screenshots, and text fields count as visible because of their caret. It therefore judges what a visitor sees, not whether the CSS contains `outline: none`.
- **Text zoom:** the page is compared with itself at normal size. Only what breaks through zooming counts.
- **Third parties:** console errors from foreign scripts appear in the notices and do not count against the site.
- **Hidden elements** (screen-reader-only text, closed menus) never count.
