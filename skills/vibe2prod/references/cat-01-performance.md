# Category 1: Performance

Measured by `scripts/lighthouse.mjs`. Gates P1–P4, thresholds in [scoring.md](scoring.md).

Lighthouse runs three times and the median of each metric counts, because single runs drift by 5 to 10 points. A run without a complete result is repeated up to two times. If it still fails, P1–P4 are inconclusive: an unstable measurement says nothing about the site.

Lighthouse runs before everything else, never next to it, so that other work on the machine does not slow the page down.

## Reading the result

`lighthouse.json` holds `medians`, the single `runs`, and `evidence["performance/opportunities"]`: what Lighthouse suggests, by its own title.

| Metric | Good | Needs improvement | Poor | Gate limit |
|---|---|---|---|---|
| LCP | ≤ 2.5 s | up to 4.0 s | > 4.0 s | 4.0 s |
| CLS | ≤ 0.1 | up to 0.25 | > 0.25 | 0.25 |
| TBT (lab) | ≤ 200 ms | up to 600 ms | > 600 ms | 600 ms |

An LCP of 3.2 s is "needs improvement", not "poor": it passes P2 and is still worth a finding.

INP cannot be measured in a lab. With `PAGESPEED_API_KEY` set, `field_data` holds real-user values for public URLs, including INP. Field data informs the report and decides no gate.

Performance findings carry no point values (see scoring.md).
