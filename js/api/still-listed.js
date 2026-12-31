// =============================================================================
// api/still-listed.js — is a card that search found still in the list its page shows?
//
// data/search/ is rebuilt once a week, while the Japanese card list changes daily and Sets
// asks TCGdex live. A card removed or renumbered since then is still found, but a tick
// for it would show nowhere. So a new tick from search asks here first.
// =============================================================================

import { LANGUAGES } from '../config.js';
import { hasAsianCard } from './asian-source.js';
import { catalogueRows, getCatalogCards } from './catalog.js';
import { hasJpCard } from './jp-source.js';
import { loadOverrides } from './overrides.js';
import { overrideCards } from './overrides-model.js';
import { hasOwnSets } from './printed-model.js';
import { dexByName, router } from './router.js';

const setLists = new Map(); // `${lang} ${set}` → promise of its cards by id, while the page is open

/**
 * For Sets: is the card in its set's list, in that language?
 * @param {string} id without the language, as in 'sv05-003'
 * @returns {Promise<boolean|null>} null: the list could not be loaded
 */
export const inSetList = (id, set, lang) =>
  cardsOfSet(set, lang).then(
    cards => cards.has(id),
    () => null,
  );

/** A card's versions (variants.js), or null when they are not known. The same arguments. */
export const variantsInSet = (id, set, lang) =>
  cardsOfSet(set, lang).then(
    cards => cards.get(id)?.variants || null,
    () => null,
  );

function cardsOfSet(set, lang) {
  const at = `${lang} ${set}`;
  if (!setLists.has(at)) {
    const cards = router.getSetCards(set, { lang }).then(res => {
      if (res.noVersions) setLists.delete(at); // good for this answer; asked again next time
      return new Map(res.cards.map(c => [c.id, c]));
    });
    cards.catch(() => setLists.delete(at)); // asked again next time
    setLists.set(at, cards);
  }
  return setLists.get(at);
}

/**
 * For a Master set that has the card by its illustrator, rarity or name: is it in the English
 * card list?
 * @returns {Promise<boolean|null>} null: the list could not be loaded
 */
export const inEnglishList = id => catalogueRows(new Set([id])).then(rows => rows && rows.has(id));

/**
 * For Master sets and My binder: is it among the cards of one of these Pokémon?
 * @param {string} id without the language; of a European card its English card's
 * @param {string} badge 'JP' for a Japanese card
 * @param {string[]} names
 * @returns {Promise<boolean|null>} null: the list could not be loaded
 */
export async function inPokemonList(id, badge, names) {
  if (badge === 'JP') return hasJpCard(`JP_${id}`, names);
  if (hasOwnSets(LANGUAGES.find(l => l.badge === badge)?.code)) return hasAsianCard(id, badge, names);
  const dex = await dexByName();
  if (overrideCards(await loadOverrides(), names, { dexByName: dex }).some(c => c.id === id)) return true;
  const list = await getCatalogCards(names, { dexByName: dex });
  return list && list.cards.some(c => c.id === id);
}
