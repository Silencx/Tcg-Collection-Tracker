// =============================================================================
// api/refresh-model.js — may a card list that was just loaded take the place of the one that
// is there? DOM-free.
//
// An old list stays until a whole new one is in hand: with TCGdex down, or with one Pokémon
// or language of several missing, the new one would take cards off the page.
// =============================================================================

import { countVersions, keepVersions } from './versions-model.js';

/**
 * @typedef {{cards:object[], missing?:string[], noVersions?:string[], setNamesAll?:object, setMeta?:object}} CardList
 */

const isEmpty = map => !Object.keys(map || {}).length;

/** Does a loaded list lack cards, or the names of the sets, that TCGdex should have given? */
const isShort = (list, old) => list.missing?.length > 0 || (isEmpty(list.setNamesAll?.en) && !isEmpty(old.setNamesAll?.en));

/** A language whose sets did not come keeps the names it had: a card has a tile there only by them. */
function withOldNames(list, old) {
  const names = { ...list.setNamesAll };
  for (const [code, sets] of Object.entries(old.setNamesAll || {})) if (isEmpty(names[code])) names[code] = sets;
  const setMeta = { ...list.setMeta };
  for (const [key, map] of Object.entries(old.setMeta || {})) setMeta[key] = { ...map, ...setMeta[key] };
  return { ...list, setNamesAll: names, setMeta };
}

/**
 * @param {CardList|null} got what was loaded; null when that failed
 * @param {CardList|null} old the list there is
 * @returns {CardList|null} `old` itself when it stays; null when there is neither
 */
export function newerList(got, old) {
  if (!old) return got;
  const oldGaps = old.missing?.length || 0;
  // A list that was short itself may be replaced by one that is less so.
  if (!got || (isShort(got, old) && !(got.missing?.length < oldGaps))) return old;
  return keepVersions(withOldNames(got, old), old);
}

/** Would the page show the same cards with the same versions? */
export function sameCards(a, b) {
  const ids = new Set(a.cards.map(c => c.id));
  return a.cards.length === b.cards.length && b.cards.every(c => ids.has(c.id)) && countVersions(a.cards) === countVersions(b.cards);
}
