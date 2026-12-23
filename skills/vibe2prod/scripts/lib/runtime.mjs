// Resolves the npm packages the measurement scripts need and launches Chromium.
//
// Lookup order:
//   1. $VIBE2PROD_RUNTIME, default ~/.cache/vibe2prod/runtime (the documented setup)
//   2. the global npm root
// Never a node_modules above this file or the working directory: a project-level install puts the
// skill inside the audited project, and resolving upwards would run code from the repo under audit.

import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const RUNTIME_DIR = process.env.VIBE2PROD_RUNTIME || join(homedir(), '.cache', 'vibe2prod', 'runtime');
export const PACKAGES = ['playwright', '@axe-core/playwright', 'lighthouse'];

export const INSTALL_HINT =
  `Install the script runtime once:\n` +
  `  npm install --prefix "${RUNTIME_DIR}" ${PACKAGES.join(' ')}\n` +
  `  "${join(RUNTIME_DIR, 'node_modules', '.bin', 'playwright')}" install chromium`;

export const SANDBOX_HINT =
  `Chromium is installed but could not start. This is usually the agent's command sandbox, which blocks ` +
  `browsers, local ports, or network access. Do not reinstall anything: run the same command again with ` +
  `permission to run outside the sandbox.`;

// kind: "missing" (package or browser not installed) or "blocked" (installed, could not start)
export class ToolingError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

let globalRoot;
function bases() {
  if (globalRoot === undefined) {
    try {
      globalRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().replace(/node_modules$/, '');
    } catch { globalRoot = null; }
  }
  return [RUNTIME_DIR, globalRoot].filter(Boolean);
}

export function loadPackage(name) {
  for (const base of bases()) {
    const dir = join(base, 'node_modules', name);
    if (!existsSync(dir)) continue;
    try { return createRequire(join(base, 'noop.js'))(name); } catch {}
  }
  throw new ToolingError('missing', `${name} is not installed.\n${INSTALL_HINT}`);
}

export function lighthouseCli() {
  for (const base of bases()) {
    const cli = join(base, 'node_modules', 'lighthouse', 'cli', 'index.js');
    if (existsSync(cli)) return cli;
  }
  throw new ToolingError('missing', `lighthouse is not installed.\n${INSTALL_HINT}`);
}

export function classifyLaunchError(message) {
  return /Executable doesn't exist|playwright install/i.test(message) ? 'missing' : 'blocked';
}

export const launchChromium = async () => (await startChromium()).browser;

export async function startChromium() {
  const { chromium } = loadPackage('playwright');
  try {
    // Playwright switches Chromium's own sandbox off by default. Audited pages are untrusted, so it
    // stays on, except for root and for systems that do not allow it (some Linux containers).
    if (process.getuid?.() !== 0) {
      try {
        return { browser: await chromium.launch({ headless: true, chromiumSandbox: true }), sandboxed: true };
      } catch (err) {
        if (!/sandbox/i.test(err.message) || process.platform !== 'linux') throw err;
      }
    }
    return { browser: await chromium.launch({ headless: true, chromiumSandbox: false }), sandboxed: false };
  } catch (err) {
    const kind = classifyLaunchError(err.message);
    throw new ToolingError(kind, `chromium failed to launch: ${err.message.split('\n')[0]}\n${kind === 'missing' ? INSTALL_HINT : SANDBOX_HINT}`);
  }
}

// Exit 3 = tooling missing or blocked → the affected gates are INCONCLUSIVE, never failed.
export function runMain(main) {
  main().catch((err) => {
    console.error(err instanceof ToolingError ? err.message : err.stack);
    process.exit(err instanceof ToolingError ? 3 : 1);
  });
}
