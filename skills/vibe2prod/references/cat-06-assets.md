# Category 6: Assets

| Check | Problem | Severity |
|---|---|---|
| `image-formats` | PNG, JPEG, or GIF over 20 KB, judged by the content type actually delivered | MEDIUM |
| `responsive-images` | image without `srcset` that is wider than 800 px and more than twice its display size | MEDIUM |
| `broken-links` | link target answers with an error: internal / external | HIGH / MEDIUM |
| `font-loading` | `@font-face` without `font-display` | LOW |
| `favicon` (As1) | no icon link and no `/favicon.ico` | MEDIUM |
| `apple-touch-icon`, `manifest`, `theme-color` | missing | LOW |
| `fake-bold-italic` | text asks for a bold or italic font face that is not loaded, so the browser fakes it | MEDIUM |
| `font-sprawl` | more than two / three font families, code fonts not counted | LOW / MEDIUM |

**Links:** up to 50 targets. HEAD first, then GET. A 401, 403, 429, or timeout means "could not be verified", not "broken". Private addresses are not requested when a live site is audited.

**Never recommend image quality below 85 %.** Default to 90 %. The gains come from the format, the right size per device, and loading priority.
