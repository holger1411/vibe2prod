# Category 2: Accessibility

- **A1, A2:** axe-core runs inside the audit's own browser session (`scripts/page-audit.mjs`). Violations with impact `critical` decide A1, `serious` decides A2. The evidence names the rule, the number of elements, an example selector, and axe's help URL.
- **Score:** the Lighthouse accessibility score × 17. Each failing Lighthouse audit is listed with its exact share.
- **A3** (`lang`) is in Cat 3.

Automated tools find only part of all accessibility problems. A pass means "no automatically detectable violation", not "accessible". Say so when the user asks about compliance.

What axe and Lighthouse do not cover is scored elsewhere, so nothing counts twice: tap targets in Cat 9, focus, zoom, reading order, and link names in Cat 7, the quality of alt texts in Cat 8.
