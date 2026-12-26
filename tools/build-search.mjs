#!/usr/bin/env node
// =============================================================================
// tools/build-search.mjs — data/search/{code}.json, the lists card search reads.
//
// Made from data/cat/, data/jp-cat/, data/jp-extra.json, data/species.json and
// data/sets.json; no requests.
// The data refresh runs it on Mondays, so these files may be a few days behind the Japanese
// list; js/api/still-listed.js allows for that. A file whose cards did not change
// is written back byte for byte, and one whose card list is gone is removed.
//
//   npm run build-search
// =============================================================================

import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { asianDex, ASIAN } from './lib/asian-dex.mjs';
import { stampBuiltAt } from './lib/built-at.mjs';
import { countCards, formatSearch, searchBody, searchBodyJp } from './lib/search-index.mjs';

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const OUT = resolve(DATA, 'search');
const readJson = (...path) => JSON.parse(readFileSync(resolve(DATA, ...path), 'utf8'));
const shardRows = dir =>
  readdirSync(resolve(DATA, dir))
    .filter(f => /^cards-.+\.json$/.test(f))
    .flatMap(f => readJson(dir, f).rows);

function bodies() {
  const meta = readJson('sets.json');
  const out = [];
  if (existsSync(resolve(DATA, 'cat', 'index.json'))) {
    const codes = Object.keys(readJson('cat', 'index.json').langs);
    const lists = Object.fromEntries(codes.map(code => [code, shardRows(`cat/${code}`)]));
    const dex = asianDex(lists, readJson('species.json'));
    for (const code of codes) {
      const copies = existsSync(resolve(DATA, 'cat', code, 'copied.json')) ? readJson('cat', code, 'copied.json').rows : [];
      out.push(searchBody(code, lists[code], copies, meta, dex.get(code)));
      if (!ASIAN.includes(code)) continue;
      const none = [...dex.get(code)].filter(([, found]) => !found.length).map(([id]) => id);
      if (none.length)
        console.log(
          `[build-search] ${code}: no Pokémon found for ${none.length} of ${dex.get(code).size} cards: ${none.slice(0, 12).join(', ')}`,
        );
    }
  }
  if (existsSync(resolve(DATA, 'jp-cat', 'sets.json'))) {
    const extra = existsSync(resolve(DATA, 'jp-extra.json')) ? readJson('jp-extra.json') : null;
    out.push(searchBodyJp(shardRows('jp-cat'), extra));
  }
  return out;
}

const kb = n => `${(n / 1024).toFixed(0)} KB`;

// Everything is read before anything is written: a broken list leaves all files as they were.
const all = bodies();
const builtAt = new Date().toISOString();
mkdirSync(OUT, { recursive: true });
let raw = 0,
  zipped = 0;
for (const body of all) {
  const file = resolve(OUT, `${body.lang}.json`);
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  let prev = null;
  try {
    prev = before && JSON.parse(before);
  } catch {
    /* rewritten below */
  }
  const text = formatSearch(stampBuiltAt(body, prev, builtAt));
  if (text !== before) writeFileSync(file, text);
  const gz = gzipSync(text).length;
  raw += Buffer.byteLength(text);
  zipped += gz;
  console.log(
    `[build-search] ${body.lang}: ${countCards(body)} cards, ${kb(Buffer.byteLength(text))} (${kb(gz)} gzipped), ` +
      (text === before ? 'unchanged' : 'written'),
  );
}
const keep = new Set(all.map(b => `${b.lang}.json`));
for (const f of readdirSync(OUT)) if (!keep.has(f)) unlinkSync(resolve(OUT, f));
console.log(`[build-search] ${all.length} files, ${kb(raw)} (${kb(zipped)} gzipped)`);
