#!/usr/bin/env node
// =============================================================================
// tools/build-cameos.mjs — data/cameos.json: the English cards a Pokémon is in the picture of,
// for Master sets that include cameos.
//
// From RotomAmiti's Cameo Pokémon Card Database, a public Google Sheet kept by one collector,
// who is named in the site's footer and the README. Nine requests, one per generation. Only
// cards of data/cat/en/ count, so run it after build-catalog. A tab that cannot be read, or an
// answer that lost over a tenth of the cards, keeps the committed file.
//
//   npm run build-cameos
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { DIGITAL_SERIES } from '../js/config.js';
import { stampBuiltAt } from './lib/built-at.mjs';
import { cameosBody, sheetRows } from './lib/cameos.mjs';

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
const text = JSON.stringify(stampBuiltAt(body, prev, new Date().toISOString()));
if (text !== before) writeFileSync(OUT, text);
const kb = n => `${(n / 1024).toFixed(0)} KB`;
const elsewhere = [...otherSets.values()].reduce((a, b) => a + b, 0);
console.log(
  `[build-cameos] ${rows.length} rows: ${Object.keys(body.pokemon).length} Pokémon on ${body.cards} English cards, ` +
    `${kb(text.length)} (${kb(gzipSync(text).length)} gzipped), ${text === before ? 'unchanged' : 'written'}. ` +
    `${elsewhere} rows are of sets without an English list here, ${unmatched.length} matched no card.`,
);
if (process.argv.includes('--log')) console.log([...unmatched, ...[...otherSets].map(([s, n]) => `set ${s}: ${n}`)].join('\n'));
