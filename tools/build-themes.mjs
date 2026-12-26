#!/usr/bin/env node
// =============================================================================
// tools/build-themes.mjs — data/themes.json: the illustrator and the rarity of the English
// cards, for Master sets made of those.
//
// From TCGdex's GraphQL, keyless and about six requests. Only cards of data/cat/en/ count, so run
// it after build-catalog. An answer that lost over a tenth of the cards keeps the committed
// file.
//
//   npm run build-themes
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { DIGITAL_SERIES } from '../js/config.js';
import { stampBuiltAt } from './lib/built-at.mjs';
import { themesBody } from './lib/themes.mjs';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const OUT = resolve(DATA, 'themes.json');
const GQL = 'https://api.tcgdex.net/v2/graphql';
const QUERY = 'query($f:CardsFilters,$p:Int!,$k:Int){ cards(filters:$f, pagination:{page:$p,itemsPerPage:$k}){ id illustrator rarity } }';
const PAGE = 5000;
const MIN_SHARE = 0.9;
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

async function cardsOf(category) {
  const out = [];
  for (let p = 1; p <= 20; p++) {
    const r = await fetch(GQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { f: { category }, p, k: PAGE } }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`GraphQL ${category}: HTTP ${r.status}`);
    const j = await r.json();
    const list = j?.data?.cards;
    if (!Array.isArray(list)) throw new Error(`GraphQL ${category}: ${j?.errors?.[0]?.message || 'no data'}`);
    out.push(...list.filter(Boolean));
    if (list.length < PAGE) return out;
  }
  throw new Error(`GraphQL ${category}: still paging at ${PAGE * 20} cards`);
}

const { setSeries } = readJson(resolve(DATA, 'sets.json'));
const english = resolve(DATA, 'cat', 'en');
const ids = new Set();
for (const f of readdirSync(english).filter(f => /^cards-.+\.json$/.test(f)))
  for (const [set, num] of readJson(resolve(english, f)).rows) if (!DIGITAL_SERIES.has(setSeries[set])) ids.add(`${set}-${num}`);

const cards = (await Promise.all(['Pokemon', 'Trainer', 'Energy'].map(cardsOf))).flat();
const body = themesBody(cards, id => ids.has(id));
const before = existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
let prev = null;
try {
  prev = before && JSON.parse(before);
} catch {
  /* rewritten below */
}
if (body.cards < (prev?.cards ?? ids.size) * MIN_SHARE) {
  console.error(`[build-themes] only ${body.cards} cards with an illustrator; the committed file stays`);
  process.exit(1);
}
const text = JSON.stringify(stampBuiltAt(body, prev, new Date().toISOString()));
if (text !== before) writeFileSync(OUT, text);
const kb = n => `${(n / 1024).toFixed(0)} KB`;
console.log(
  `[build-themes] ${body.cards} of ${ids.size} cards, ${Object.keys(body.artists).length} illustrators, ` +
    `${Object.keys(body.rarities).length} rarities, ${kb(text.length)} (${kb(gzipSync(text).length)} gzipped), ` +
    (text === before ? 'unchanged' : 'written'),
);
