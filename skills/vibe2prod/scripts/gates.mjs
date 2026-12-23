#!/usr/bin/env node
// Computes the 2Prod verdict and the Readiness Score.
//
//   node gates.mjs <run-dir>             merges the run's result files with judgement.json, writes
//                                        measurements.json and verdict.json, updates the journal
//   node gates.mjs <measurements.json>   recomputes from a saved measurements file
//
// Prints one JSON object. Exit 2 = something is missing or malformed; the message names it.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { usageError, writeOwn } from './lib/cli.mjs';
import { compareRuns, journalHome, pruneRuns, readJournal, writeJournal } from './lib/journal.mjs';
import { buildFindings, mergeParts, PARTS } from './lib/merge.mjs';
import { sanitize } from './lib/redact.mjs';
import { compute, MeasurementError } from './lib/scoring.mjs';
import { VERSION } from './lib/version.mjs';

const json = (path) => {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (err) { throw new MeasurementError(`${path}: ${err.message}`); }
};

function fromRunDir(dir) {
  const meta = json(join(dir, 'run.json'));
  const parts = Object.fromEntries(PARTS.map((name) => [name, existsSync(join(dir, `${name}.json`)) ? json(join(dir, `${name}.json`)) : null]));
  for (const [name, part] of Object.entries(parts)) {
    const foreign = part && ((part.target && meta.target && part.target !== meta.target) || (meta.mode === 'remote' && part.url && part.url !== meta.url));
    if (foreign) throw new MeasurementError(`${name}.json measures ${part.target ?? part.url}, but this run is about ${meta.target ?? meta.url}. Repeat it with audit.mjs --only ${name}.`);
    if (part && part.skill_version !== VERSION) throw new MeasurementError(`${name}.json was measured by vibe2prod ${part.skill_version ?? 'before 1.0'}, this is ${VERSION}. Run the audit again.`);
  }
  const file = join(dir, 'judgement.json');
  const judgement = existsSync(file) ? json(file) : {};
  const measurements = mergeParts(meta.mode, parts, judgement);
  const verdict = compute(measurements);
  const findings = buildFindings(measurements, verdict, parts, judgement);
  // A disputed result is shown next to the verdict. It never changes it.
  for (const [id, reason] of Object.entries(judgement.disputed ?? {})) verdict.twoprod.notes.push(`${id} disputed by the auditor (result unchanged): ${reason}`);

  const entry = {
    run: basename(dir), url: meta.url, mode: meta.mode, skill_version: VERSION, twoprod: verdict.twoprod,
    readiness: verdict.readiness.total, categories: verdict.readiness.categories,
    checks: Object.fromEntries(findings.filter((f) => f.kind === 'check').map((f) => [f.id, f.severity])),
  };
  const home = journalHome(dir);
  let previous = null;
  if (home) {
    previous = compareRuns(entry, readJournal(home));
    writeJournal(home, entry);
    pruneRuns(home);
  }
  const result = sanitize({
    skill_version: VERSION, run: dir, url: meta.url, mode: meta.mode, ...verdict, findings, previous,
    notices: [
      ...Object.entries(meta.parts ?? {}).filter(([, p]) => p.error).map(([name, p]) => `${name} not measured: ${p.error}`),
      ...Object.values(parts).flatMap((p) => p?.notes ?? []),
      ...(parts.secrets?.problems ?? []),
      ...(parts.secrets?.informational?.length ? ['Supabase anon key found. It is meant to be public; the data behind it is only as safe as the Row Level Security policies.'] : []),
      ...(parts.secrets?.review?.length ? [`${parts.secrets.review.length} key-shaped value(s) look like stand-ins and did not count: see secrets.json → review`] : []),
      ...(parts.page?.seo_hints ?? []).map((h) => `SEO hint (not scored): ${h}`),
      ...(home ? [] : ['the run directory is outside .vibe2prod/artifacts, so no run history was kept and there is no comparison']),
    ],
  });
  writeOwn(join(dir, 'measurements.json'), `${JSON.stringify(measurements, null, 2)}\n`);
  writeOwn(join(dir, 'verdict.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

const path = process.argv[2];
if (!path || !existsSync(path)) usageError('usage: node gates.mjs <run-dir | measurements.json>');
try {
  const result = statSync(path).isDirectory() ? fromRunDir(resolve(path)) : { skill_version: VERSION, ...compute(json(path)) };
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  if (!(err instanceof MeasurementError)) throw err;
  console.error(`gates.mjs: ${err.message}`);
  process.exit(2);
}
