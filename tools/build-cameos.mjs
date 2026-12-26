#!/usr/bin/env node
// =============================================================================
// tools/build-cameos.mjs — data/cameos.json: the English cards a Pokémon is in the picture of,
// for Master sets that include cameos.
//
// From RotomAmiti's Cameo Pokémon Card Database, a public Google Sheet kept by one collector,
// who is named in the site's footer and the README. Nine requests, one per generation. Only
// cards of data/cat/en/ count, so run it after build-catalog. The cards' print variants come
// along from TCGdex's GraphQL, one request per ten sets: asked for in the page they cost it
// seconds. A tab or answer that cannot be read, or one that lost over a tenth of the cards,
// keeps the committed file.
//
//   npm run build-cameos
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { DIGITAL_SERIES } from '../js/config.js';
import { stampBuiltAt } from './lib/built-at.mjs';
import { normalizeVariants } from '../js/api/variants.js';
import { cameosBody, packedPrints, sheetRows } from './lib/cameos.mjs';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const OUT = resolve(DATA, 'cameos.json');
const SHEET = 'https://docs.google.com/spreadsheets/d/18nIkOgqQrHZTz0TrH_gL1e1nL1RcHiCmPF5finAjToY';
const TABS = [0, 2112540589, 1642805847, 623394955, 907311085, 1750206679, 2096460131, 692781906, 1784063283]; // Gen 1 to 9
const MIN_SHARE = 0.9;
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

async function tab(gid) {
  const r = await fetch(`${SHEET}/export?format=csv&gid=${gid}`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok || !/^text\/csv/.test(r.headers.get('content-type') || '')) throw new Error(`tab ${gid}: HTTP ${r.status}`);
  return sheetRows(await r.text());
}

const GQL = 'https://api.tcgdex.net/v2/graphql';
const FIELDS =
  'id localId name suffix rarity category trainerType dexId set{id} ' +
  'variants{normal reverse holo firstEdition wPromo} variants_detailed{type subtype stamp size foil}';
const SETS_AT_ONCE = 10;

/** card id → print variants, of the cards asked for that have any. */
async function printsOf(ids) {
  const sets = [...new Set([...ids].map(id => id.slice(0, id.lastIndexOf('-'))))].sort();
  const out = new Map();
  for (let i = 0; i < sets.length; i += SETS_AT_ONCE) {
    const asked = sets.slice(i, i + SETS_AT_ONCE);
    const query = `{ ${asked.map((s, n) => `s${n}: cards(filters:{id:${JSON.stringify(`${s}-`)}}, pagination:{page:1,itemsPerPage:1000}){ ${FIELDS} }`).join(' ')} }`;
    const r = await fetch(GQL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) throw new Error(`GraphQL: HTTP ${r.status}`);
    const { data, errors } = await r.json();
    if (!data) throw new Error(`GraphQL: ${errors?.[0]?.message || 'no data'}`);
    for (const d of Object.values(data).flat()) {
      const v = d && ids.has(d.id) && normalizeVariants(d);
      if (v) out.set(d.id, v);
    }
  }
  return out;
}

const { setSeries, names } = readJson(resolve(DATA, 'sets.json'));
const english = resolve(DATA, 'cat', 'en');
const cards = new Map();
for (const f of readdirSync(english).filter(f => /^cards-.+\.json$/.test(f)))
  for (const [set, num, name] of readJson(resolve(english, f)).rows)
    if (!DIGITAL_SERIES.has(setSeries[set])) cards.set(`${set}-${num}`, { id: `${set}-${num}`, name });
const pokemon = new Map(readJson(resolve(DATA, 'species.json')).species.map(([dex, , name]) => [dex, name]));

const rows = (await Promise.all(TABS.map(tab))).flat();
const { body, otherSets, unmatched } = cameosBody(rows, { setNames: names.en, cards: [...cards.values()], pokemon });
const before = existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
let prev = null;
try {
  prev = before && JSON.parse(before);
} catch {
  /* rewritten below */
}
if (!body.cards || body.cards < (prev?.cards ?? 0) * MIN_SHARE) {
  console.error(`[build-cameos] only ${body.cards} cards; the committed file stays`);
  process.exit(1);
}
const prints = await printsOf(
  new Set(Object.values(body.pokemon).flatMap(sets => Object.entries(sets).flatMap(([s, nums]) => nums.split(' ').map(n => `${s}-${n}`)))),
);
if (prints.size < body.cards * MIN_SHARE) {
  console.error(`[build-cameos] print variants for only ${prints.size} of ${body.cards} cards; the committed file stays`);
  process.exit(1);
}
body.prints = packedPrints(prints);
const text = JSON.stringify(stampBuiltAt(body, prev, new Date().toISOString()));
if (text !== before) writeFileSync(OUT, text);
const kb = n => `${(n / 1024).toFixed(0)} KB`;
const elsewhere = [...otherSets.values()].reduce((a, b) => a + b, 0);
console.log(
  `[build-cameos] ${rows.length} rows: ${Object.keys(body.pokemon).length} Pokémon on ${body.cards} English cards, ` +
    `prints of ${prints.size} in ${body.prints.length} kinds, ${kb(text.length)} (${kb(gzipSync(text).length)} gzipped), ${text === before ? 'unchanged' : 'written'}. ` +
    `${elsewhere} rows are of sets without an English list here, ${unmatched.length} matched no card.`,
);
if (process.argv.includes('--log')) console.log([...unmatched, ...[...otherSets].map(([s, n]) => `set ${s}: ${n}`)].join('\n'));
