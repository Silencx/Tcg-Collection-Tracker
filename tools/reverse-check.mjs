#!/usr/bin/env node
// =============================================================================
// tools/reverse-check.mjs — check the BW/XY/SM reverse-holo rule against TCGplayer
// (docs/data-source-plan.md, Phase 4). TCGdex has no reverse data for those sets, so
// js/api/variants.js works them out from rarity and the app draws them dashed.
//
// Writes data/reverse-check.json, the reverses TCGplayer lists too (the app drops their
// dashed outline), and with --issue N the rows of data/print-overrides.json for the ones
// it does not list (`absent`) or lists against the rule. A rerun replaces both. What each
// answer means is in tools/lib/reverse-check.mjs.
//
// By hand, after tools/tcgcsv-probe.mjs. Requests: TCGCSV's printings, one per set and
// build (about 38, 150 ms apart, cached next to the products), and TCGdex GraphQL (about 7).
// Run: node tools/reverse-check.mjs [--issue N] [--dry-run]
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REVERSE_GAP } from '../js/api/variants.js';
import { conflictLines, writeConflicts } from './lib/conflicts.mjs';
import { formatPrintOverrides, readPrintOverrides, withImport } from './lib/print-overrides.mjs';
import { cachedTcgplayer, printingsOf, tcgdexEnglishPrints } from './lib/print-sources.mjs';
import { checkReverses, formatConfirmed, reverseGroups, reverseRows } from './lib/reverse-check.mjs';
import { ourSets } from './lib/tcgcsv.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(ROOT, 'data');
const OVERRIDES = resolve(DATA, 'print-overrides.json');
const CONFIRMED = resolve(DATA, 'reverse-check.json');

const readJSON = p => JSON.parse(readFileSync(p, 'utf8'));
const text = p => (existsSync(p) ? readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : '');
const list = cards => cards.map(c => `${c.set}-${c.number}${c.reason ? ` (${c.reason})` : ''}`).join(', ');
const log = s => console.log(`[reverse] ${s}`);

async function main() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const at = argv.indexOf('--issue');
  const issue = at >= 0 ? Number(argv[at + 1]) : null;
  if (issue !== null && (!Number.isInteger(issue) || issue < 1)) throw new Error('--issue N: the GitHub issue the import belongs to');

  const before = text(OVERRIDES);
  const json = before ? JSON.parse(before) : { prints: [] };
  const existing = readPrintOverrides(json);
  if (existing.length !== (json.prints || []).length) throw new Error('data/print-overrides.json has rows the app skips: fix them first');
  if (existing.some(r => r.issue === issue && (r.size || r.stamp)))
    throw new Error(`issue #${issue} holds another import: give the reverse holos their own issue`);

  const rows = readdirSync(resolve(DATA, 'cat/en'))
    .filter(f => /^cards-[a-z0]\.json$/.test(f))
    .flatMap(f => readJSON(resolve(DATA, 'cat/en', f)).rows || []);
  const tp = cachedTcgplayer(ROOT);
  const bySet = reverseGroups(tp.groups, ourSets('en', { sets: readJSON(resolve(DATA, 'sets.json')), rows }));
  const missing = [...REVERSE_GAP].filter(id => !bySet.has(id));
  if (missing.length) log(`no TCGplayer group for ${missing.join(', ')}: left inferred`);
  const pr = await printingsOf(tp.dir, [...bySet.values()]);
  const td = await tcgdexEnglishPrints();
  const res = checkReverses(td.cards, bySet, pr.printings);

  const total = res.confirmed.length + res.absent.length + res.unchecked.length;
  log(
    `TCGCSV build ${tp.build}, ${bySet.size} sets: of ${total} inferred reverse holos, ${res.confirmed.length} confirmed, ${res.absent.length} absent, ${res.unchecked.length} unchecked; ${res.extra.length} more that the rule does not give; ${res.agreed} cards without one on both sides`,
  );
  for (const k of ['absent', 'unchecked', 'extra']) if (res[k].length) log(`${k}: ${list(res[k])}`);
  // An answer this far from the rule (99.9% in October) is a broken read, not news.
  if (res.confirmed.length < total * 0.9) throw new Error('under 90% confirmed: nothing written');

  const save = (file, was, next) => {
    const changed = was !== next;
    if (changed && !dryRun) writeFileSync(file, next);
    return changed ? (dryRun ? 'would change (dry run)' : 'written') : 'unchanged';
  };
  log(`data/reverse-check.json ${save(CONFIRMED, text(CONFIRMED), formatConfirmed(res.confirmed))}`);
  if (issue)
    log(`data/print-overrides.json ${save(OVERRIDES, before, formatPrintOverrides(withImport(existing, reverseRows(res, issue), issue)))}`);
  else if (res.absent.length + res.extra.length)
    log('no --issue N: the absent and extra ones were not written to data/print-overrides.json');
  log(`requests: TCGCSV ${pr.requests}, TCGdex ${td.requests}`);
  writeConflicts(resolve(ROOT, 'tools/conflicts.json'), 'reverse-check', res.conflicts);
  for (const line of conflictLines(res.conflicts, '[reverse]')) console.log(line);
}

main().catch(err => {
  console.error(`[reverse] ${err.message}`);
  process.exit(1);
});
