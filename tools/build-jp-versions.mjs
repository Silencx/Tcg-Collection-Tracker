#!/usr/bin/env node
// =============================================================================
// tools/build-jp-versions.mjs — data/jp-versions.json: the versions of Japanese cards
// (Poké Ball and Master Ball patterns, reverse holo, 1st Edition), for the boxes to tick.
//
// TCGdex's GraphQL knows no Japanese cards, so this asks for one card at a time, only cards
// that may have versions, four at a time with a pause after each. A card that is published
// is not asked for again. What counts as certain is in tools/lib/jp-versions.mjs.
// A failed request costs nothing that is published. On a 403 or 429 it stops at once.
//
//   npm run build-jp-versions
//   node tools/build-jp-versions.mjs --all    # published cards too; says which differ now
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jpCardId, jpCardRows, readJpExtra } from '../js/api/jp-model.js';
import { namesSpecies } from '../js/api/match-model.js';
import { priceRefs, uniqueSetCodes } from '../js/api/prices-model.js';
import { stampBuiltAt } from './lib/built-at.mjs';
import { EDITION_SETS, listedPatterns, mergeVersions, readPublished, versionsBody, versionsOf } from './lib/jp-versions.mjs';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const OUT = resolve(DATA, 'jp-versions.json');
const API = 'https://api.tcgdex.net/v2';
const AT_ONCE = 4,
  PAUSE_MS = 100,
  MAX_FAILED = 10;
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The Japanese list: every row once, and set key → the code TCGdex may know it by. */
function japaneseList() {
  const dir = resolve(DATA, 'jp-cat'),
    extra = readJpExtra(readJson(resolve(DATA, 'jp-extra.json')));
  const rows = new Map();
  for (const f of readdirSync(dir).filter(n => n.startsWith('cards-')))
    for (const r of readJson(resolve(dir, f)).rows) rows.set(`${r[0]}_${r[4]}`, r);
  return { rows: [...rows.values()], codes: uniqueSetCodes([...readJson(resolve(dir, 'sets.json')).sets, ...extra.sets]) };
}

/** The cards worth asking about: [{card, ref, set, dex, patterns, editions}]. */
function candidates() {
  const { rows, codes } = japaneseList(),
    patterns = listedPatterns(rows),
    { species } = readJson(resolve(DATA, 'species.json'));
  return jpCardRows(rows).flatMap(([set, , name, , key]) => {
    const card = `${set}_${key}`,
      editions = EDITION_SETS.has(set);
    if (!editions && !patterns.has(card)) return [];
    const [ref] = priceRefs(jpCardId(set, key), { jpCodes: codes }),
      dex = species.filter(([, , n]) => namesSpecies(name, n)).map(([n]) => n);
    return ref && dex.length ? [{ card, ref, set, dex, patterns: patterns.get(card), editions }] : [];
  });
}

/** Ask for every card. @returns {Promise<{details:Map<string, object|null>, stopped:string|null}>} */
async function askAll(list) {
  const details = new Map();
  let next = 0,
    failed = 0,
    stopped = null;
  const worker = async () => {
    while (next < list.length && !stopped) {
      const { card, ref } = list[next++];
      try {
        const r = await fetch(`${API}/${ref[0]}/cards/${encodeURIComponent(ref[1])}`, { signal: AbortSignal.timeout(20_000) });
        if (r.status === 403 || r.status === 429) stopped = `HTTP ${r.status}`;
        else if (r.ok || r.status === 404) details.set(card, r.ok ? await r.json() : null);
        else throw new Error(`HTTP ${r.status}`);
      } catch (e) {
        if (++failed >= MAX_FAILED) stopped ||= `${failed} requests failed, the last with ${e.message}`;
      }
      await sleep(PAUSE_MS);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return { details, stopped };
}

/** One line per set: how many cards have versions, and why the others have none. */
function report(list, cards, why) {
  const bySet = new Map();
  for (const c of list) {
    const s = bySet.get(c.set) || bySet.set(c.set, { shown: 0, why: {} }).get(c.set);
    if (cards.has(c.card)) s.shown++;
    else s.why[why.get(c.card) || 'not asked'] = (s.why[why.get(c.card) || 'not asked'] || 0) + 1;
  }
  for (const [set, { shown, why: reasons }] of [...bySet].sort((a, b) => b[1].shown - a[1].shown))
    console.log(
      `  ${set}: ${shown} with versions${Object.entries(reasons)
        .map(([r, n]) => `; ${n} ${r}`)
        .join('')}`,
    );
}

async function main() {
  const prev = existsSync(OUT) ? readJson(OUT) : null,
    published = readPublished(prev),
    list = candidates();
  const ask = process.argv.includes('--all') ? list : list.filter(c => !published.has(c.card));
  console.log(
    `[build-jp-versions] ${list.length} cards may have versions, ${published.size} are published; asking TCGdex for ${ask.length}`,
  );
  const { details, stopped } = await askAll(ask);
  const found = new Map(),
    why = new Map();
  for (const c of ask) {
    if (!details.has(c.card)) continue;
    const res = versionsOf(details.get(c.card), c);
    if (res.prints) found.set(c.card, res.prints);
    else why.set(c.card, res.why);
  }
  const { cards, differs } = mergeVersions(published, found);
  report(list, cards, why);
  if (differs.length) console.log(`[build-jp-versions] published otherwise, kept as they are: ${differs.join(', ')}`);
  if (cards.size) writeFileSync(OUT, `${JSON.stringify(stampBuiltAt(versionsBody(cards), prev, new Date().toISOString()))}\n`);
  console.log(`[build-jp-versions] ${cards.size} cards with versions`);
  if (stopped) {
    console.error(`[build-jp-versions] stopped early: ${stopped}. What was published stays.`);
    process.exitCode = 1;
  }
}

await main();
