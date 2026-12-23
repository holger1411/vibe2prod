# Category 5: Security

Headers of the final response after redirects. Gates V2 and Sec1–Sec3 in [scoring.md](scoring.md).

| Check | Problem | Severity |
|---|---|---|
| `https-redirect` | no HTTPS at all / `http://` does not redirect | CRITICAL / HIGH |
| `hsts`, `csp`, `x-content-type-options` | header missing | HIGH |
| `x-frame-options` | neither this header nor `frame-ancestors` in the CSP | HIGH |
| `referrer-policy` | missing | MEDIUM |
| `permissions-policy` | missing | LOW |
| `cookie-flags` | cookie without `Secure` or `SameSite`, session cookie without `HttpOnly` | MEDIUM |
| `mixed-content` | insecure request while loading / insecure URL in the HTML | CRITICAL / MEDIUM |
| `public-source-maps` | source map can be downloaded | LOW |

`HttpOnly` is expected of session, auth, and token cookies only. CSRF and consent cookies must be readable by scripts.

In local mode all header checks are deferred: they belong to the host. Public source maps are a deliberate choice for some sites, so ask rather than accuse.

This category reads what a browser sees. It is no penetration test. Leaked secrets are in Cat 8.5.
