# Category 10: Stack Freshness

Local mode only, and only with a `package.json`. Otherwise the category is left out of the score. Measured by `scripts/stack.mjs` with live lookups. **Never answer "is this version current?" from memory.** If a lookup fails, the check is inconclusive. Never turn that into "no known vulnerabilities".

Package names and versions go to registry.npmjs.org, api.npmjs.org, and api.osv.dev. Left out are packages that `.npmrc` or the lockfile assigns to another registry, workspace packages, and anything from Git or a file. `npm:` aliases are looked up under their real name.

Installed versions come from `node_modules` or the lockfile (npm, pnpm, Yarn, `bun.lock`), not from the range in `package.json`. The binary `bun.lockb` cannot be read. Where a lockfile does not mark development packages (Yarn, Bun, pnpm 9), a package counts as dev-only when nothing under `dependencies` leads to it. Without a readable lockfile only direct dependencies are checked, and the notices say so.

| Check | Problem | Severity |
|---|---|---|
| `pkg:<name>` | installed version is deprecated | CRITICAL |
| | two or more major versions behind | HIGH |
| | one major version behind (LOW for 0.x versions) | MEDIUM |
| | minor version behind | LOW |
| `vulnerabilities` | known advisory for any lockfile entry | as in the advisory, LOW for dev-only packages, MEDIUM when it names none |
| | package known to be malicious | CRITICAL |
| `dependency-integrity` | direct dependency does not exist on npm, or npm replaced it for security reasons | CRITICAL |
| | scoped package (`@org/name`) that is not on npm and not in the lockfile: private or missing, ask | MEDIUM |
| | younger than 30 days with under 1,000 weekly downloads | HIGH |
| `node-runtime` | Node version from `.nvmrc`, `.node-version`, or `engines` is not a supported LTS line | HIGH |

`pkg:<name>` covers frameworks, UI libraries, build tools, and TypeScript, listed in `scripts/lib/stack-rules.mjs`. This is no replacement for `npm outdated`.

A critical finding in `vulnerabilities` or `dependency-integrity` keeps a local project out of the green bands.

AI assistants sometimes invent package names, and attackers register them. Report the evidence and ask what the package was meant to be. Never call a package malicious on suspicion, and never remove one yourself.

## Fixing

- Within a major version: show the version diff and wait for approval. Ask before running an install.
- Across major versions: never automatically. Link the framework's own migration guide, looked up live (through a docs tool such as Context7 if there is one).
- Vulnerabilities: go to the version in `fixed_in`. The two rules above apply.
