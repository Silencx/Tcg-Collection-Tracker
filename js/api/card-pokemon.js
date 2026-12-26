// =============================================================================
// api/card-pokemon.js — which Pokémon a card shows, from its id alone.
//
// My binder stores card ids. Names and scans come from a saved list per Pokémon, which can
// be gone (storage full, "Clear cache"). This finds the Pokémon again in our own card files,
// so that its list can be loaded once more. It reads every file of a language, about 1 MB
// for English and 2.6 MB for Japanese, so it is only asked for cards without data.
// =============================================================================

import { asianNames } from './asian-source.js';
import { catalogueRows } from './catalog.js';
import { rowDexIds } from './catalog-model.js';
import { jpNames } from './jp-source.js';
import { cardIsSpecies, dexByNameFrom } from './match-model.js';
import { loadOverrides } from './overrides.js';
import { overrideId } from './overrides-model.js';

const isJp = id => id.startsWith('JP_');
const enId = id => id.slice(id.indexOf('_') + 1); // a European tile is on an English card

/**
 * @param {string[]} ids binder card ids ('DE_sv05-003', 'JP_cyber-judge_1')
 * @param {Array<{name:string, dex:number}>} catalog state.speciesCatalog
 * @returns {Promise<{pokemon:Map<string,string>, failed:boolean}>} id → Pokémon name, without
 *   the ids no file lists. `failed`: a file could not be read, so an id may be in that one
 */
export async function pokemonOfCards(ids, catalog) {
  const cards = new Map(); // id → {name, dexIds}
  const jp = ids.filter(isJp),
    other = ids.filter(id => !isJp(id));
  let failed = false;
  const overrides = await loadOverrides();
  for (const r of overrides) {
    const at = overrideId(r);
    for (const id of r.lang === 'ja' ? jp : r.lang === 'en' ? other : []) {
      if ((r.lang === 'ja' ? id : enId(id)) === at) cards.set(id, { name: r.name, dexIds: r.dexId });
    }
  }
  const asian = await asianNames(other);
  failed ||= !asian;
  for (const [id, card] of asian || []) cards.set(id, card);
  if (other.length) {
    const rows = await catalogueRows(new Set(other.map(enId)));
    failed ||= !rows;
    for (const id of other) {
      const row = rows?.get(enId(id));
      if (row) cards.set(id, { name: row[2], dexIds: rowDexIds(row) });
    }
  }
  if (jp.length) {
    const names = await jpNames(new Set(jp));
    failed ||= !names;
    for (const [id, name] of names || []) cards.set(id, { name });
  }

  const dexByName = dexByNameFrom(catalog);
  const out = new Map();
  for (const [id, card] of cards) {
    const text = card.name.toLowerCase();
    // The full rule tries a pattern for each Pokémon, so it is only asked where it can match.
    const hit = catalog.find(
      p => (text.includes(p.name.toLowerCase()) || card.dexIds?.includes(p.dex)) && cardIsSpecies(card, p.name, dexByName),
    );
    if (hit) out.set(id, hit.name);
  }
  return { pokemon: out, failed };
}
