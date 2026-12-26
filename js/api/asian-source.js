// =============================================================================
// api/asian-source.js — the Chinese, Korean, Thai and Indonesian cards of a Pokémon, for
// Master sets and My binder.
//
// These languages have sets of their own, so their cards are not on the English list. They
// come from data/search/{code}.json, where the build wrote each card's Pokédex number
// (tools/lib/asian-dex.mjs). Only cards TCGdex lists in the language itself: a list copied
// from Japanese (tools/lib/copied.mjs) does not say that a card came out there.
//
// The ids are those of Sets (`TW_S4-001`), so both know a card by the same one.
// =============================================================================

import { LANGUAGES } from '../config.js';
import { standInBase, tcgdexCardBase } from './card-image-model.js';
import { cardIsSpecies } from './match-model.js';
import { hasOwnSets } from './printed-model.js';
import { dexByName } from './router.js';
import { searchList } from './search.js';

export const ASIAN_LANGS = LANGUAGES.filter(l => hasOwnSets(l.code));
const BADGES = ASIAN_LANGS.map(l => l.badge);

/** One language's list, in the shape of search-model.ownList. */
const listOf = badge => searchList(false, [badge]);

/**
 * @param {string[]} names the Pokémon; a card of two of them goes to the first
 * @param {string[]} [badges] languages; others than the five are ignored
 * @returns {Promise<{cards:Array<{id, badge, code, color, setId, setName, serie, date, symbol,
 *   localId, name, species, scan}>, failed:string[]}>} `failed`: languages whose list could
 *   not be loaded
 */
export async function getAsianCards(names, badges = BADGES) {
  const dex = await dexByName();
  const failed = [];
  const lists = await Promise.all(
    ASIAN_LANGS.filter(l => badges.includes(l.badge)).map(async lang => {
      const list = await listOf(lang.badge).catch(() => null);
      if (!list) failed.push(lang.badge);
      return (list || []).flatMap(c => {
        const species = names.find(n => cardIsSpecies({ name: c.name, dexIds: c.dex }, n, dex));
        if (!species) return [];
        return {
          id: `${lang.badge}_${c.id}`,
          badge: lang.badge,
          code: lang.code,
          color: lang.color,
          setId: c.set.id,
          setName: c.set.name,
          serie: c.set.serie,
          date: c.set.date,
          symbol: c.set.symbol,
          localId: c.num,
          name: c.name,
          species,
          scan: c.scan,
        };
      });
    }),
  );
  return { cards: lists.flat(), failed };
}

/** Scan addresses, best first: TCGdex's own where it has one, then the Japanese card's. */
export function asianArt({ code, serie, setId, localId, scan }, standIn) {
  const bases = [scan && tcgdexCardBase(code, serie, setId, localId), standIn && standInBase(code, serie, setId, localId)].filter(Boolean);
  const at = size => bases.map(b => `${b}/${size}.webp`);
  return { lo: at('low'), hi: at('high') };
}

/** Is this id ('S4-001') one of these Pokémon's cards in that language? null: not loaded. */
export async function hasAsianCard(id, badge, names) {
  const { cards, failed } = await getAsianCards(names, [badge]);
  return failed.length ? null : cards.some(c => c.id === `${badge}_${id}`);
}

/** Card ids ('TW_S4-001') → {name, dexIds}, for those that are listed; null when a list failed. */
export async function asianNames(ids) {
  const out = new Map();
  for (const badge of BADGES) {
    const mine = new Set(ids.filter(id => id.startsWith(`${badge}_`)));
    if (!mine.size) continue;
    const list = await listOf(badge).catch(() => null);
    if (!list) return null;
    for (const c of list) if (mine.has(`${badge}_${c.id}`)) out.set(`${badge}_${c.id}`, { name: c.name, dexIds: c.dex });
  }
  return out;
}
