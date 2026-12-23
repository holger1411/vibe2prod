// Stops a process together with everything it started, including children in their own process
// group (Chrome under Lighthouse, dev servers under npm).
import { spawnSync } from 'node:child_process';

export function descendants(pid) {
  if (process.platform === 'win32') return [];
  const rows = (spawnSync('ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8' }).stdout ?? '').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const out = [];
  const queue = [pid];
  while (queue.length) { const parent = queue.pop(); for (const [p, pp] of rows) if (pp === parent && !out.includes(p)) { out.push(p); queue.push(p); } }
  return out;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const send = (pids, signal) => { for (const pid of pids) { try { process.kill(pid, signal); } catch {} } };

// `known`: descendants seen earlier, in case an intermediate process is already gone.
export async function killTree(pid, known = [], grace = 3000) {
  if (process.platform === 'win32') { spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']); return; }
  const pids = [...new Set([pid, ...descendants(pid), ...known])];
  send(pids, 'SIGTERM');
  for (const end = Date.now() + grace; Date.now() < end && pids.some(alive);) await new Promise((r) => setTimeout(r, 100));
  send(pids.filter(alive), 'SIGKILL');
}
