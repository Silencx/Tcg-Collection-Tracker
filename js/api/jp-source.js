// =============================================================================
// jp-source.js — the Japanese cards for a Pokémon list, from the best source present.
//
//   1. The CATALOGUE (data/jp-cat/, built by tools/build-jp-catalog.mjs from PokéWallet):
//      every Japanese set, any Pokémon. Committed and served; step 2 answers only if
//      the files are missing (for example after the catalogue is withdrawn).
//   2. BULBAPEDIA (data/jp/ snapshot → live wikitext, via the router): only the Pokémon
//      pre-built in the snapshot (or reachable live), and only the 21 sets
//      JP_BULBA_SET_MAP knows.
// With the catalogue present, Bulbapedia's snapshot still fills in cards the catalogue
// lacks (World Champions Pack). Either way every row gets the stable id from
// jp-model.js, so a tick survives the source changing underneath it.
// data/jp-extra.json adds the sets PokéWallet does not list (from TCGdex and Limitless, written by
// tools/jp-check.mjs --sets and tools/jp-limitless.mjs), card by card, so it only fills in once PokéWallet lists one.
// Last, the Japanese overrides (data/overrides.json) add cards no source lists, for sets
// the catalogue knows (overrides-model.js).
//
// The versions of a card, where they are certain, come from data/jp-versions.json (jp-versions.js).
//
// @returns {{ rows: JpRow[], sets: Map<setKey, JpSet>, source: 'catalogue'|'bulbapedia', noVersions?: true, failed?: true }}
//   JpRow { id, setKey, number, numKey, cardName, pokemonName, variants? }
//   noVersions: the file with the versions could not be loaded
//   failed: a part of the catalogue could not be loaded, so cards can be missing
//   JpSet { key, name, code, date, era, limitless, sym }
// =============================================================================

import { JP_BULBA_SET_MAP } from './bulba-jp.js';
import { router, dexByName } from './router.js';
import { snapshot } from './providers/snapshot.js';
import { jsonFiles } from './json-files.js';
import { loadOverrides } from './overrides.js';
import { overrideJpRows } from './overrides-model.js';
import { loadJpVersions } from './jp-versions.js';
import { namesSpecies } from './providers/tcgdex.js';
import { setSlug } from './local-images.js';
import { jpCardId, jpCardRows, jpNumKey, readJpExtra, speciesShardLetter } from './jp-model.js';

const CAT_BASE = new URL('../../data/jp-cat/', import.meta.url);

// Session memo of promises, like snapshot.js: a missing catalogue is answered once.
const loadCat = jsonFiles(CAT_BASE);

/** The catalogue's set table, or null when there is no catalogue. */
export async function catalogueSets() {
  const j = await loadCat('sets.json');
  return Array.isArray(j?.sets) && j.sets.length ? j.sets : null;
}

/** Every Japanese set we have cards for, PokéWallet's and ours: [{key, code, …}]. */
export async function jpSetList() {
  const [cat, extra] = await Promise.all([catalogueSets(), loadCat('../jp-extra.json')]);
  const sets = cat || [],
    known = new Set(sets.map(s => s.key));
  return [...sets, ...readJpExtra(extra).sets.filter(s => !known.has(s.key))];
}

/** Catalogue rows [setKey, number, name, print, numKey] that show the Pokémon `name`. */
function addCatalogueRows(from, name, rows, seen) {
  for (const r of from) {
    if (!namesSpecies(r[2], name)) continue;
    const id = jpCardId(r[0], r[4]);
    if (seen.has(id)) continue; // a shared card goes to the first-listed Pokémon
    seen.add(id);
    rows.push({ id, setKey: r[0], number: r[1], numKey: r[4], cardName: r[2], pokemonName: name });
  }
}

/** Cards of the sets PokéWallet does not list, for the Pokémon asked for. */
async function addExtraRows(names, rows, sets, seen) {
  const extra = readJpExtra(await loadCat('../jp-extra.json'));
  for (const s of extra.sets) if (!sets.has(s.key)) sets.set(s.key, s);
  for (const name of names) addCatalogueRows(extra.rows, name, rows, seen);
}

/** A JP set's metadata from the hand-made Bulbapedia table, in catalogue shape. */
function bulbaSet(jpset) {
  const m = JP_BULBA_SET_MAP[jpset];
  return m
    ? {
        key: setSlug(jpset),
        name: jpset,
        code: m.code,
        date: m.date || null,
        era: m.era || null,
        limitless: m.code || null,
        sym: m.sym || null,
      }
    : null;
}

function addBulbaRows(raw, rows, sets, seen) {
  for (const r of raw || []) {
    const meta = sets.get(setSlug(r.jpset)) || bulbaSet(r.jpset);
    if (!meta) continue; // unknown set — same rule as before
    const numKey = jpNumKey(r.jpnum);
    const id = jpCardId(meta.key, numKey);
    if (seen.has(id)) continue;
    seen.add(id);
    sets.set(meta.key, meta);
    rows.push({ id, setKey: meta.key, number: r.jpnum, numKey, cardName: r.pokemonName, pokemonName: r.pokemonName });
  }
}

/**
 * @param {string[]} names  the Pokémon list
 * @param {{live?:boolean}} [opts]  `live:false` never reaches Bulbapedia over the
 *   network (used by the boot migration, which must stay quick)
 * @param {Set<string>} [opts.keep] the ticked cards: a ticked sealed product stays listed
 * @param {boolean} [opts.variants] false: without the versions, for a caller that only counts
 */
export async function getJpCards(names, { live = true, keep, variants = true } = {}) {
  const [found, versions] = await Promise.all([jpCardsOf(names, { live, keep }), variants ? loadJpVersions() : new Map()]);
  for (const r of found.rows) if (versions?.has(r.id)) r.variants = versions.get(r.id);
  return versions ? found : { ...found, noVersions: true };
}

/** A card's versions (variants.js), or null when none are known. */
export const jpVariants = async id => (await loadJpVersions())?.get(id) || null;

async function jpCardsOf(names, { live, keep }) {
  const rows = [],
    seen = new Set(),
    sets = new Map();
  const catSets = await catalogueSets();

  if (catSets) {
    for (const s of catSets) sets.set(s.key, s);
    const letters = [...new Set(names.map(speciesShardLetter).filter(Boolean))];
    const files = await Promise.all(letters.map(l => loadCat(`cards-${l}.json`)));
    const shards = new Map(letters.map((l, i) => [l, jpCardRows(files[i]?.rows, keep)]));
    for (const name of names) {
      // Cards only (jpCardRows): no sealed products, and a separately-listed print is a
      // variant of its base card, which is what the checklist shows.
      addCatalogueRows(shards.get(speciesShardLetter(name)) || [], name, rows, seen);
    }
    // Whatever Bulbapedia's committed snapshot has that the catalogue does not.
    const snap = await snapshot.getJpRawPartial(names).catch(() => null);
    addBulbaRows(snap?.data, rows, sets, seen);
    await addExtraRows(names, rows, sets, seen);
    await addOverrideRows(names, rows, sets, seen);
    return { rows, sets, source: 'catalogue', ...(files.some(f => !f) && { failed: true }) };
  }

  const raw = live ? await router.getJpRaw(names) : (await snapshot.getJpRawPartial(names).catch(() => null))?.data || [];
  addBulbaRows(raw, rows, sets, seen);
  await addExtraRows(names, rows, sets, seen);
  await addOverrideRows(names, rows, sets, seen);
  return { rows, sets, source: 'bulbapedia' };
}

/**
 * Is this card among the Japanese cards of these Pokémon now?
 * @returns {Promise<boolean|null>} null when their part of the catalogue could not be read
 */
export async function hasJpCard(id, names) {
  const letters = [...new Set(names.map(speciesShardLetter).filter(Boolean))];
  const parts = await Promise.all([catalogueSets(), ...letters.map(l => loadCat(`cards-${l}.json`))]);
  if (parts.some(p => !p)) return null;
  return (await getJpCards(names, { live: false, variants: false })).rows.some(r => r.id === id);
}

/**
 * The names of these Japanese cards, from the catalogue and the sets we added; null when a
 * file of the catalogue could not be read.
 * @param {Set<string>} ids
 * @returns {Promise<Map<string, string>|null>}
 */
export async function jpNames(ids) {
  const shards = await Promise.all([...'0abcdefghijklmnopqrstuvwxyz'].map(l => loadCat(`cards-${l}.json`)));
  if (shards.some(s => !s)) return null;
  const extra = readJpExtra(await loadCat('../jp-extra.json'));
  const out = new Map();
  for (const rows of [extra.rows, ...shards.map(s => jpCardRows(s.rows, ids))]) {
    for (const r of rows) if (ids.has(jpCardId(r[0], r[4]))) out.set(jpCardId(r[0], r[4]), r[2]);
  }
  return out;
}

async function addOverrideRows(names, rows, sets, seen) {
  const over = await loadOverrides();
  if (!over.some(r => r.lang === 'ja')) return;
  rows.push(...overrideJpRows(over, names, sets, { seen, dexByName: await dexByName() }));
}
