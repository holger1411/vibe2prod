#!/usr/bin/env node
// Phase 1 dependency check: can the measurement scripts run here?
// Exit 0 = ready. Exit 3 = something is missing or blocked; the message says which and what to do.
import { launchChromium, lighthouseCli, loadPackage, runMain, ToolingError } from './lib/runtime.mjs';

runMain(async () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 19)) {
    throw new ToolingError('missing', `Node ${process.versions.node} is too old: Lighthouse 13 needs Node 22.19 or newer.`);
  }
  loadPackage('@axe-core/playwright');
  lighthouseCli();
  const browser = await launchChromium();
  console.log(`runtime ok: node ${process.versions.node}, chromium ${browser.version()}, axe and lighthouse found`);
  await browser.close();
});
