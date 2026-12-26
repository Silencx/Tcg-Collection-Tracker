// =============================================================================
// api/catalog.js — TCGdex's card catalogue (data/cat/, tools/build-catalog.mjs), loaded
// for the router. The reading rules are in catalog-model.js.
//
// Every answer is null when the catalogue cannot give a whole one: no index, no list for
// that language, or a shard that failed to load. The router then goes on to the
// per-Pokémon shards and live TCGdex, exactly as before the catalogue existed.
// =============================================================================

import { readCatalogIndex, readCatalogShard, shardLettersFor, matchCatalog, catalogSetCards } from './catalog-model.js';
import { jsonFiles } from './json-files.js';

const CAT_BASE = new URL('../../data/cat/', import.meta.url);

const load = jsonFiles(CAT_BASE);

/** The catalogue's index, or null when there is none. */
export async function catalogIndex() {
  return readCatalogIndex(await load('index.json'));
}

/** letter → rows for `letters` of language `code`; null if any of them failed. */
async function loadShards(code, letters) {
  const got = await Promise.all(letters.map(async l => [l, readCatalogShard(await load(`${code}/cards-${l}.json`))]));
  return got.every(([, rows]) => rows) ? new Map(got) : null;
}

/**
 * The English cards of every Pokémon in `names`.
 * @param {Map<string, number>} [opts.dexByName] Pokémon name → National Dex number
 * @returns {Promise<{cards:Array, empty:string[], builtAt:string}|null>}
 */
export async function getCatalogCards(names, { setSeries = null, dexByName = null } = {}) {
  const idx = await catalogIndex();
  const en = idx?.langs.en;
  if (!en) return null;
  const shards = await loadShards('en', shardLettersFor(names, en.shards));
  if (!shards) return null;
  return { ...matchCatalog(shards, names, { setSeries, dexByName }), builtAt: idx.builtAt };
}

/**
 * The English rows of these card ids ('sv05-003'), from every shard; null when a shard is
 * missing, as an id could be in that one.
 * @param {Set<string>} ids
 * @returns {Promise<Map<string, Array>|null>}
 */
export async function catalogueRows(ids) {
  const all = await allEnglishRows();
  return all && new Map([...ids].filter(id => all.has(id)).map(id => [id, all.get(id)]));
}

let english = null;

/** Every English row by its card id, from every shard; null when one of them is missing. */
export async function allEnglishRows() {
  if (english) return english;
  const en = (await catalogIndex())?.langs.en;
  const shards = en && (await loadShards('en', en.shards));
  if (!shards) return null;
  const out = new Map();
  for (const rows of shards.values()) for (const r of rows) out.set(`${r[0]}-${r[1]}`, r);
  english = out;
  return out;
}

/** Language code → the ids of the sets whose card list is a copy; {} with no catalogue. */
export async function copiedSets() {
  const idx = await catalogIndex();
  const out = {};
  for (const [code, l] of Object.entries(idx?.langs || {})) if (l.copied) out[code] = l.copied;
  return out;
}

/**
 * Every card of one set in language `code` (LANGUAGES code). A copied set is one file;
 * any other loads all of that language's shards, so the router asks only when TCGdex's
 * own one-request answer failed. null when the catalogue has no card of that set.
 */
export async function getCatalogSetCards(setId, { code = 'en', setSeries = null } = {}) {
  const idx = await catalogIndex();
  const lang = idx?.langs[code];
  if (!lang) return null;
  if (lang.copied?.includes(setId)) {
    const rows = readCatalogShard(await load(`${code}/copied.json`));
    const copies = rows ? catalogSetCards([rows], setId, { setSeries, code }) : [];
    return copies.length ? copies : null;
  }
  const shards = await loadShards(code, lang.shards);
  if (!shards) return null;
  const cards = catalogSetCards(shards.values(), setId, { setSeries, code });
  return cards.length ? cards : null;
}
