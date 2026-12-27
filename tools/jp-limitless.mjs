#!/usr/bin/env node
// =============================================================================
// tools/jp-limitless.mjs — Japanese Pokémon cards that Limitless TCG lists and PokéWallet and
// TCGdex do not: whole sets for data/jp-extra.json, and M-P promos for data/overrides.json.
//
// By hand. One page per set (SETS, PROMOS). A set is described in EXTRA_SETS
// (tools/lib/jp-check.mjs). Trainer and Energy cards are left out: the app shows Japanese
// cards by Pokémon. A promo row leaves by itself once PokéWallet lists the card
// (tools/prune-overrides.mjs), and is not written when we have the card already.
// Run: node tools/jp-limitless.mjs [--issue N] [--dry-run]    --issue N writes the promos
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSpeciesFile } from '../js/api/species-model.js';
import { formatExtra, limitlessPromoRows, limitlessSet, mergeExtra } from './lib/jp-check.mjs';
import { limitlessList } from './lib/limitless.mjs';
import { readOverridesFile } from './lib/override-files.mjs';
import { formatOverrides } from './lib/overrides.mjs';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const SETS = ['MP1', 'MEE', 'MEM', 'MEZ', 'MG'];
const PROMOS = { code: 'MP', set: 'm-p-promotional-cards', tail: '/M-P' };

const readJSON = p => JSON.parse(readFileSync(p, 'utf8'));
const log = s => console.log(`[jp-limitless] ${s}`);

function write(file, next, dryRun) {
  const at = resolve(DATA, file),
    was = existsSync(at) ? readFileSync(at, 'utf8').replace(/\r\n/g, '\n') : '';
  if (next !== was && !dryRun) writeFileSync(at, next);
  log(`data/${file} ${next === was ? 'unchanged' : dryRun ? 'would change (dry run)' : 'written'}`);
}

/** The numbers we list in a Japanese set. */
function listed(set) {
  const files = readdirSync(resolve(DATA, 'jp-cat')).filter(f => /^cards-[a-z0]\.json$/.test(f));
  return files.flatMap(f =>
    readJSON(resolve(DATA, 'jp-cat', f))
      .rows.filter(r => r[0] === set)
      .map(r => r[1]),
  );
}

async function main() {
  const argv = process.argv.slice(2),
    dryRun = argv.includes('--dry-run'),
    at = argv.indexOf('--issue'),
    issue = at >= 0 ? Number(argv[at + 1]) : null;
  if (issue !== null && !(Number.isInteger(issue) && issue > 0)) throw new Error('--issue N: the GitHub issue the cards belong to');
  const { catalog } = readSpeciesFile(readJSON(resolve(DATA, 'species.json')));

  const made = await Promise.all(SETS.map(async id => limitlessSet(id, await limitlessList(id, { jp: true }), catalog)));
  for (const { set, rows } of made) log(`${set.key}: ${rows.length} Pokémon cards of ${set.cards}`);
  const extra = resolve(DATA, 'jp-extra.json');
  const all = { sets: made.map(m => m.set), rows: made.flatMap(m => m.rows) };
  write('jp-extra.json', formatExtra(mergeExtra(existsSync(extra) ? readJSON(extra) : null, all)), dryRun);

  const { rows: existing, malformed } = readOverridesFile(resolve(DATA, 'overrides.json'));
  if (malformed) throw new Error('data/overrides.json has rows the app skips: fix them first');
  const others = existing.filter(r => r.issue !== issue);
  const have = [...listed(PROMOS.set), ...others.filter(r => r.lang === 'ja' && r.set === PROMOS.set).map(r => r.number)];
  const promos = limitlessPromoRows(await limitlessList(PROMOS.code, { jp: true }), { ...PROMOS, have, catalog, issue });
  log(`${PROMOS.set}: ${promos.length} to add: ${promos.map(p => `${p.number} ${p.name}`).join(', ')}`);
  if (issue) write('overrides.json', formatOverrides([...others, ...promos]), dryRun);
}

main().catch(err => {
  console.error(`[jp-limitless] ${err.message}`);
  process.exit(1);
});
