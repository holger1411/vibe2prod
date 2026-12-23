# Auditing a local project

The audit needs a **production** build. Dev-server bundles are unoptimised and give misleading numbers.

## 1. Detect the project

Read `package.json` and the framework config (`astro.config.*`, `next.config.*`, `vite.config.*`, `svelte.config.*`, `nuxt.config.*`, `remix.config.*`). Without a `package.json`, an `index.html` in the root means a plain static site. With neither, stop: "I couldn't detect a web project here. Pass a URL or change to the project root."

In a monorepo, find the web app's own directory and use it as `--project-root`. If there are several, ask which one.

## 2. Install and build

| Lockfile | Install | Run a script |
|---|---|---|
| `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` | `pnpm run <script>` |
| `yarn.lock` | `yarn install --immutable` (Yarn 1: `--frozen-lockfile`) | `yarn <script>` |
| `bun.lock`, `bun.lockb` | `bun install --frozen-lockfile` | `bun run <script>` |
| `package-lock.json` | `npm ci` | `npm run <script>` |
| none | `npm install`, and note that builds are not reproducible | `npm run <script>` |

With several lockfiles, follow `packageManager` in `package.json`, otherwise the newest one, and mention the conflict. If `node_modules` already matches the lockfile, skip the install: `npm ci` deletes and rebuilds that folder.

If the build fails, stop and show the error. There is nothing to audit.

## 3. Audit

| Project | Arguments for `audit.mjs` (plus `--project-root .`) |
|---|---|
| Vite, Astro (static) | `--serve-dir dist` |
| Next.js | `--serve "npm start -- -p 3000" --port 3000` |
| Next.js with `output: 'export'` | `--serve-dir out` |
| Nuxt | `--serve "node .output/server/index.mjs" --port 3000` |
| SvelteKit | `--serve "npm run preview -- --port 4173" --port 4173` |
| SvelteKit with the static adapter | `--serve-dir build` |
| Astro with a server adapter | `--serve "npm run preview -- --port 4321" --port 4321` |
| Remix, React Router | `--serve "npm start" --port 3000` |
| Static site without a build step | `--serve-dir . --root-served` |

- `--serve-dir` behaves like a static host: real 404 status, `404.html` if there is one, gzip. A single-page app that relies on a rewrite to `index.html` still works for its start page.
- **Sub-path sites** (GitHub Pages, `base` in Vite and Astro, `basePath` in Next.js): `--serve-dir` detects the prefix. With `--serve`, add `--base /repo/`. `robots.txt` still has to answer at the root of the host, because crawlers look nowhere else.
- `--serve` runs the project's code. So do install and build. If the user did not write the project or does not trust it, ask first, above all before running the audit outside a sandbox.
- `--serve` refuses a port that is already in use, so that no foreign server is audited by mistake. Pick another port. Never stop a process you did not start.
- The secret scan reads the build output. It is found automatically (`.next`, `.output`, `.svelte-kit`, `dist`, `build`, `out`). Name it with `--build-dir` if it is elsewhere. Only the part browsers can fetch is scanned. With `--root-served`, dotfiles and `node_modules` are left out, and a root `.env` is a MEDIUM finding: whether the host really hides it can only be checked live.

## What differs from a live audit

- **Deferred:** Sec1–Sec3 and R3, together with the header, HTTPS, compression, and caching checks. They belong to the host. They count neither for nor against the project, and the local denominator is 23.
- **V2** passes on localhost.
- **R4** ignores paths the platform adds after deployment (`/_vercel/…`, `/.netlify/…`, `/cdn-cgi/…`).
- **R2** is measured but does not block a green band, because a local server's 404 behaviour may differ from the host's.
- **Hosts:** the production host in `canonical` and `og:url` is not compared with localhost.
- **Cat 10** runs only here, because it needs `package.json` and a lockfile.

Label the result "Local 2Prod (code-only)" and recommend a second audit of the live URL.
