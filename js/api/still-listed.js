// =============================================================================
// api/still-listed.js — is a card that search found still in the list its page shows?
//
// data/search/ is rebuilt once a week, while the Japanese card list changes daily and Sets
// asks TCGdex live. A card removed or renumbered since then is still found, but a tick
// for it would show nowhere. So a new tick from search asks here first.
// =============================================================================

import { getCatalogCards } from './catalog.js';
import { hasJpCard } from './jp-source.js';
import { loadOverrides } from './overrides.js';
import { overrideCards } from './overrides-model.js';
import { dexByName, router } from './router.js';

const setLists = new Map(); // `${lang} ${set}` → promise of its card ids, while the page is open

/**
 * For Sets: is the card in its set's list, in that language?
 * @param {string} id without the language, as in 'sv05-003'
 * @returns {Promise<boolean|null>} null: the list could not be loaded
 */
export function inSetList(id, set, lang) {
  const at = `${lang} ${set}`;
  if (!setLists.has(at)) {
    const ids = router.getSetCards(set, { lang }).then(res => new Set(res.cards.map(c => c.id)));
    ids.catch(() => setLists.delete(at)); // asked again next time
    setLists.set(at, ids);
  }
  return setLists.get(at).then(
    ids => ids.has(id),
    () => null,
  );
}

/**
 * For Master sets and My binder: is it among the cards of one of these Pokémon?
 * @param {string} id without the language; of a Western or Asian card its English card's
 * @param {string} badge 'JP' for a Japanese card
 * @param {string[]} names
 * @returns {Promise<boolean|null>} null: the list could not be loaded
 */
export async function inPokemonList(id, badge, names) {
  if (badge === 'JP') return hasJpCard(`JP_${id}`, names);
  const dex = await dexByName();
  if (overrideCards(await loadOverrides(), names, { dexByName: dex }).some(c => c.id === id)) return true;
  const list = await getCatalogCards(names, { dexByName: dex });
  return list && list.cards.some(c => c.id === id);
}
