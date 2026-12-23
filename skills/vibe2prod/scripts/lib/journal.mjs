// Run directories and the run journal (.vibe2prod/).
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { writeOwn } from './cli.mjs';
import { redactUrl } from './http.mjs';

const RUN_ID = /^\d{8}-\d{6}$/;
const KEEP_RUNS = 10;

// A cloned project can ship .vibe2prod as symlinks. Following them would write to, or delete from,
// places outside the project.
function assertOwn(...paths) {
  for (const p of paths) {
    if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${p} is a symbolic link. vibe2prod does not write through links: remove it, or choose a run directory with --out.`);
  }
}

const homePaths = (home) => [home, join(home, 'artifacts'), join(home, 'runs.jsonl'), join(home, '.gitignore')];

export function newRunDir(base = process.cwd(), now = new Date()) {
  const id = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const home = join(base, '.vibe2prod');
  const dir = join(home, 'artifacts', id);
  assertOwn(...homePaths(home), dir);
  mkdirSync(dir, { recursive: true });
  // The directory ignores itself, so the project's own .gitignore stays untouched.
  if (!existsSync(join(home, '.gitignore'))) writeFileSync(join(home, '.gitignore'), '*\n');
  return dir;
}

// .vibe2prod/ of a run directory, or null when the run lives elsewhere (--out): no journal then,
// and nothing is ever cleaned up there.
export function journalHome(runDir) {
  const home = dirname(dirname(runDir));
  if (basename(dirname(runDir)) !== 'artifacts' || basename(home) !== '.vibe2prod' || !RUN_ID.test(basename(runDir))) return null;
  assertOwn(...homePaths(home), runDir);
  return realpathSync(home);
}

export function readJournal(home) {
  const file = join(home, 'runs.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}

// Adds the entry, or replaces the line of the same run when its verdict is recomputed.
export function writeJournal(home, entry) {
  const others = readJournal(home).filter((r) => r.run !== entry.run);
  writeOwn(join(home, 'runs.jsonl'), `${[...others, entry].map((r) => JSON.stringify(r)).join('\n')}\n`);
}

// Only directories that vibe2prod itself filled (they hold a run.json) are removed.
export function pruneRuns(home) {
  const artifacts = join(home, 'artifacts');
  const own = readdirSync(artifacts, { withFileTypes: true }).filter((d) => d.isDirectory() && RUN_ID.test(d.name) && existsSync(join(artifacts, d.name, 'run.json'))).map((d) => d.name).sort();
  for (const id of own.slice(0, -KEEP_RUNS)) rmSync(join(artifacts, id), { recursive: true, force: true });
}

const target = (r) => (r.mode === 'local' ? 'local' : redactUrl(r.url ?? ''));

// Compares with the latest earlier run of the same target. Results of different skill versions are
// not compared: a gate may measure something else now.
export function compareRuns(entry, journal) {
  const previous = journal.filter((r) => r.run < entry.run && r.mode === entry.mode && target(r) === target(entry)).at(-1);
  if (!previous) return null;
  if (previous.skill_version !== entry.skill_version) return { run: previous.run, comparable: false, reason: `run ${previous.run} used vibe2prod ${previous.skill_version}, this one ${entry.skill_version}` };
  const was = [...(previous.twoprod?.vetos_failed ?? []), ...(previous.twoprod?.failed ?? [])];
  const now = [...entry.twoprod.vetos_failed, ...entry.twoprod.failed];
  // "Not failing any more" only counts as fixed when it was measured this time.
  const unknown = entry.twoprod.inconclusive;
  return {
    run: previous.run, comparable: true,
    band: [previous.twoprod?.band ?? null, entry.twoprod.band], pct: [previous.twoprod?.pct ?? null, entry.twoprod.pct], readiness: [previous.readiness, entry.readiness],
    gates_fixed: was.filter((g) => !now.includes(g) && !unknown.includes(g)), gates_broken: now.filter((g) => !was.includes(g)), gates_not_measured: unknown,
    checks_fixed: Object.keys(previous.checks ?? {}).filter((k) => !(k in entry.checks)), checks_new: Object.keys(entry.checks).filter((k) => !(k in (previous.checks ?? {}))),
  };
}
