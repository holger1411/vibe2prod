# Category 11: Agent Readiness

Runs only with `--agents` or when the user asks. How well can assistants and AI search read the site?

**Report-only:** no gate, no points, no severity, not a defect. The standards are young and still changing, and a missing `llms.txt` never stopped anyone from publishing.

`page.json` → `agent_readiness`:

| ID | Question |
|---|---|
| AR1 | is there an `llms.txt`? |
| AR2 | does it have a heading and at least one link? |
| AR3 | does the raw HTML hold an `<h1>` and 500 characters of text without JavaScript? |
| AR4 | does the 404 page have status 404 and a link back? |
| AR5 | which of `name`, `url`, `description`, `sameAs` does the identity JSON-LD fill? |
| AR6 | does the server answer `Accept: text/markdown` with Markdown? (bonus) |
| AR7 | are there WebMCP form attributes? (bonus) |

AR3 matters most: a page that is empty without JavaScript is invisible to many agents and some crawlers. For AR6 and AR7, "absent" is normal.

`lighthouse.json` → `agentic_browsing` holds Google's experimental audits if the installed Lighthouse has them. Report them as they are, and leave the block out if it is empty.

**AI crawlers:** `ai_crawlers_disallowed` and `content_signals` state what `robots.txt` says. Blocking them is a business decision. Report it neutrally and recommend nothing. `anthropic-ai` and `Claude-Web` are no longer in use.

**Fixing** only on explicit request, never with `--ship`. Show a generated `llms.txt` before saving it. Ask for `sameAs` addresses, never invent them. A page that needs server rendering for AR3 is an architecture decision for the user.
