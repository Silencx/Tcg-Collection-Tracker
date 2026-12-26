// =============================================================================
// tools/lib/themes.mjs — data/themes.json from TCGdex's cards: who drew each English card,
// and its rarity. Pure; tools/build-themes.mjs fetches and writes.
// =============================================================================

import { naturalCompare } from '../../js/api/catalog-model.js';
import { foldArtist } from '../../js/api/themes-model.js';

/** Rarities that are half the catalogue, or none at all: no one collects by them. */
const LEFT_OUT = new Set(['None', 'Common', 'Uncommon']);

/** name → { set id → 'n n n' }, names and sets in a fixed order. */
export function packedIds(byName) {
  const out = {};
  for (const name of [...byName.keys()].sort(naturalCompare)) {
    const bySet = new Map();
    for (const id of byName.get(name)) {
      const at = id.lastIndexOf('-');
      const set = id.slice(0, at);
      (bySet.get(set) || bySet.set(set, []).get(set)).push(id.slice(at + 1));
    }
    out[name] = Object.fromEntries([...bySet.keys()].sort(naturalCompare).map(set => [set, bySet.get(set).sort(naturalCompare).join(' ')]));
  }
  return out;
}

const add = (map, key, id) => (map.get(key) || map.set(key, []).get(key)).push(id);

/**
 * @param {Array<{id:string, illustrator?:string, rarity?:string}>} cards TCGdex's
 * @param {(id:string) => boolean} listed whether the card is in our English card list
 * @returns {{builtAt:null, cards:number, artists:object, rarities:object}} `cards`: how many
 *   have an illustrator
 */
export function themesBody(cards, listed) {
  const spellings = new Map(), // folded name → spelling → card ids: "MikiTanaka" is Miki Tanaka
    rarities = new Map();
  let known = 0;
  for (const { id, illustrator, rarity } of cards) {
    if (!id || !listed(id)) continue;
    const name = illustrator?.trim(),
      key = name && foldArtist(name);
    if (key) {
      known++;
      add(spellings.get(key) || spellings.set(key, new Map()).get(key), name, id);
    }
    if (rarity && !LEFT_OUT.has(rarity)) add(rarities, rarity, id);
  }
  const artists = new Map();
  for (const bySpelling of spellings.values()) {
    const all = [...bySpelling].sort((a, b) => b[1].length - a[1].length || naturalCompare(a[0], b[0]));
    artists.set(
      all[0][0],
      all.flatMap(([, ids]) => ids),
    );
  }
  return { builtAt: null, cards: known, artists: packedIds(artists), rarities: packedIds(rarities) };
}
