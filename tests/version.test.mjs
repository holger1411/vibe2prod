import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION } from '../skills/vibe2prod/scripts/lib/version.mjs';

const json = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

test('every manifest carries the same version', () => {
  assert.equal(json('package.json').version, VERSION);
  assert.equal(json('.claude-plugin/plugin.json').version, VERSION);
  assert.equal(json('.claude-plugin/marketplace.json').plugins[0].version, VERSION);
});

test('SKILL.md stays short enough to survive context compaction', () => {
  const skill = readFileSync(new URL('../skills/vibe2prod/SKILL.md', import.meta.url), 'utf8');
  // Claude Code keeps the first 5,000 tokens of a skill; four characters per token is a cautious estimate.
  assert.ok(skill.length / 4 < 5000, `${Math.round(skill.length / 4)} tokens`);
  assert.ok(skill.match(/^description: (.*)$/m)[1].length <= 1024);
});
