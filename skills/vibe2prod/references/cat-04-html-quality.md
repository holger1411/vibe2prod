# Category 4: HTML Quality

Gate H1. The raw HTML goes to the W3C Nu validator. Live URLs are sent by default, local pages only with the user's consent (`--w3c yes`). `VIBE2PROD_NU_URL` points to a self-hosted validator (with `?out=json`), in which case nothing leaves the machine.

If the validator does not answer with a result, H1 and the three validator checks are inconclusive.

The validator also checks CSS, and its property list lags behind browsers. Messages are therefore split:

| Bucket | Check | Severity |
|---|---|---|
| errors that do not start with `CSS:` | `html-errors`, H1 | HIGH |
| `CSS:` with unknown property, pseudo-class, or at-rule | none, only counted in the notices | – |
| other `CSS:` messages | `css-messages` | LOW |
| warnings | `html-warnings` | LOW |

`semantic-structure`: exactly one `<h1>`, no skipped heading level, a `<main>` landmark. One problem is LOW, several are MEDIUM.
