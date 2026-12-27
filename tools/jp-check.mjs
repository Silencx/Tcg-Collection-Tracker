#!/usr/bin/env node
// =============================================================================
// tools/jp-check.mjs — TCGdex's Japanese card list as a second source next to PokéWallet's
// (docs/data-source-plan.md, Phase 8): what each lists that the other does not.
//
// Writes tools/jp-check-report.md (local) and, with --issue N, the Pokémon cards only
// TCGdex lists as Japanese rows of data/overrides.json; a rerun replaces that issue's
// rows. A row leaves again by itself once PokéWallet lists the card
// (tools/prune-overrides.mjs). The rules are in tools/lib/jp-check.mjs.
//
// With --sets it also writes data/jp-extra.json: the sets PokéWallet does not list at all
// (EXTRA_SETS in tools/lib/jp-check.mjs), which an override cannot add (Phase 11).
//
// By hand. One request, /v2/ja/cards, kept in tools/.cache/tcgdex/ja-cards.json;
// --offline uses that copy. Prints set keys, numbers and counts.
// Run: node tools/jp-check.mjs [--issue N] [--sets] [--dry-run] [--offline]
// =============================================================================

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSpeciesFile } from '../js/api/species-model.js';
import { compareJapanese, extraSets, formatExtra, jpOverrideRows, mergeExtra } from './lib/jp-check.mjs';
import { formatOverrides } from './lib/overrides.mjs';
import { readOverridesFile } from './lib/override-files.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(ROOT, 'data');
const CACHE = resolve(ROOT, 'tools/.cache/tcgdex/ja-cards.json');
const REPORT = resolve(ROOT, 'tools/jp-check-report.md');
const OVERRIDES = resolve(DATA, 'overrides.json');
const EXTRA = resolve(DATA, 'jp-extra.json');
const MIN_CARDS = 10000; // 13,361 on 2026-12-22: far fewer is a broken answer

const readJSON = p => JSON.parse(readFileSync(p, 'utf8'));
const log = s => console.log(`[jp-check] ${s}`);

async function tcgdexCards(offline) {
  if (offline) {
    if (!existsSync(CACHE)) throw new Error('nothing cached: run once without --offline');
    return readJSON(CACHE);
  }
  const r = await fetch('https://api.tcgdex.net/v2/ja/cards');
  if (!r.ok) throw new Error(`TCGdex: HTTP ${r.status}`);
  const cards = await r.json();
  if (!Array.isArray(cards) || cards.length < MIN_CARDS) throw new Error(`TCGdex answered under ${MIN_CARDS} cards: nothing written`);
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(cards));
  return cards;
}

function writeReport(res) {
  const text = l => l.map(c => `${c.number} ${c.name || c.ja}`).join('; ');
  const out = [
    '# Japanese card lists: TCGdex against data/jp-cat/',
    '',
    `Generated: ${new Date().toISOString()}. Local only.`,
    '',
    `TCGdex sets we do not have: ${res.unmatched.map(u => `${u.id} (${u.cards} cards)`).join(', ') || 'none'}.`,
    '',
    '| TCGdex set | Our set | TCGdex | Ours | Pokémon to add | No English name | Trainer, Energy | Under another number | Only ours | Another Pokémon |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...res.sets.map(
      s =>
        `| ${s.id} | ${s.key}${s.numbered ? '' : ' (no numbers)'} | ${s.theirs} | ${s.ours} | ` +
        `${[s.pokemon, s.unnamed, s.other, s.misfiled, s.onlyOurs, s.differ].map(l => l.length).join(' | ')} |`,
    ),
    '',
  ];
  for (const [title, list] of [
    ['Pokémon to add', 'pokemon'],
    ['No English name', 'unnamed'],
    ['Trainer and Energy cards, which the app shows nowhere', 'other'],
    ['In our list under another number', 'misfiled'],
  ]) {
    out.push(
      `## ${title}`,
      '',
      ...res.sets.filter(s => s[list].length).map(s => `- **${s.key}** (${s[list].length}): ${text(s[list])}`),
      '',
    );
  }
  out.push(
    '## Another Pokémon under the same number',
    '',
    ...res.sets
      .filter(s => s.differ.length)
      .map(s => `- **${s.key}**: ${s.differ.map(d => `${d.number} TCGdex ${d.theirs}, ours ${d.ours}`).join('; ')}`),
    '',
  );
  writeFileSync(REPORT, out.join('\n'));
}

async function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--issue');
  const issue = at >= 0 ? Number(argv[at + 1]) : null;
  if (issue !== null && (!Number.isInteger(issue) || issue < 1)) throw new Error('--issue N: the GitHub issue the cards belong to');
  const dryRun = argv.includes('--dry-run');

  const rows = new Map();
  for (const f of readdirSync(resolve(DATA, 'jp-cat')).filter(f => /^cards-[a-z0]\.json$/.test(f))) {
    for (const r of readJSON(resolve(DATA, 'jp-cat', f)).rows || []) rows.set(`${r[0]}|${r[4]}`, r);
  }
  const { catalog, native } = readSpeciesFile(readJSON(resolve(DATA, 'species.json')));
  const cards = await tcgdexCards(argv.includes('--offline'));
  const res = compareJapanese({
    cards,
    sets: readJSON(resolve(DATA, 'jp-cat/sets.json')).sets,
    rows: [...rows.values()],
    catalog,
    speciesJa: native.JP,
  });

  const sum = f => res.sets.reduce((n, s) => n + s[f].length, 0);
  log(
    `${res.sets.length} sets matched, ${res.sets.filter(s => s.numbered).length} with numbers to compare; not matched: ${res.unmatched.map(u => `${u.id} (${u.cards} cards)`).join(', ') || 'none'}`,
  );
  log(`under the same number: ${res.names.agree} the same Pokémon, ${res.names.differ} another`);
  log(
    `only TCGdex: ${sum('pokemon')} Pokémon cards to add, ${sum('unnamed')} with no English name, ${sum('other')} Trainer and Energy cards; ${sum('misfiled')} more are in our list under another number`,
  );
  for (const s of res.sets.filter(s => s.pokemon.length)) log(`  ${s.key}: ${s.pokemon.map(c => c.number.split('/')[0]).join(' ')}`);
  writeReport(res);
  log('report: tools/jp-check-report.md (local)');

  if (argv.includes('--sets')) {
    const { file, unnamed, other } = extraSets(cards, res.english, { catalog, speciesJa: native.JP });
    if (!file.sets.length) throw new Error('TCGdex lists none of the extra sets: data/jp-extra.json left as it is');
    for (const s of file.sets) log(`${s.key}: ${file.rows.filter(r => r[0] === s.key).length} Pokémon cards of ${s.cards}`);
    if (unnamed.length) log(`no English name, left out: ${unnamed.map(c => `${c.set} ${c.number}`).join(', ')}`);
    log(`${other.length} Trainer and Energy cards left out`);
    const was = existsSync(EXTRA) ? readFileSync(EXTRA, 'utf8').replace(/\r\n/g, '\n') : '';
    const text = formatExtra(mergeExtra(was && JSON.parse(was), file));
    if (text !== was && !dryRun) writeFileSync(EXTRA, text);
    log(`data/jp-extra.json ${text === was ? 'unchanged' : dryRun ? 'would change (dry run)' : 'written'}`);
  }

  const { rows: existing, malformed } = readOverridesFile(OVERRIDES);
  if (malformed) throw new Error('data/overrides.json has rows the app skips: fix them first');
  if (!issue) {
    log('no --issue N: data/overrides.json left as it is');
    return;
  }
  if (existing.some(r => r.issue === issue && r.lang !== 'ja'))
    throw new Error(`issue ${issue} holds other cards: give the Japanese ones their own`);
  const before = existsSync(OVERRIDES) ? readFileSync(OVERRIDES, 'utf8').replace(/\r\n/g, '\n') : '';
  const next = formatOverrides([...existing.filter(r => r.issue !== issue), ...jpOverrideRows(res, issue)]);
  if (next !== before && !dryRun) writeFileSync(OVERRIDES, next);
  log(`data/overrides.json ${next === before ? 'unchanged' : dryRun ? 'would change (dry run)' : 'written'}`);
}

main().catch(err => {
  console.error(`[jp-check] ${err.message}`);
  process.exit(1);
});
