// =============================================================================
// ui/also-in-model.js — "Also in: 151 (Reverse holo) · My binder", DOM-free.
//
// Names the other collections a card is ticked in. It only reads: the collections stay
// separate. It never says that you do not have a card elsewhere, because it cannot know:
//
//   · Sets lists Chinese, Korean, Thai and Indonesian cards by their own set and number,
//     Master sets and My binder by the English card's. One id is not the other's card.
//   · In My binder a card counts when you have it. One you only chose is a wish.
// =============================================================================

import { WESTERN } from '../api/search-model.js';
import { LANGUAGES } from '../config.js';
import { chosenKeys, placeStates } from './binder-model.js';
import { printOfKey, splitPrintId } from './prints-model.js';

const languageOf = badge => LANGUAGES.find(l => l.badge === badge);

/** Is this a language that Sets lists by other cards than Master sets and My binder do? */
export function cannotCompare(badge) {
  const lang = languageOf(badge);
  return !!lang && !WESTERN.includes(lang.code);
}

/** The sentence for such a language, seen from one collection; null for every other. */
export function compareNote(badge, here) {
  if (!cannotCompare(badge)) return null;
  const cards = `${languageOf(badge).label} cards`;
  return here === 'set'
    ? `${cards} in Sets cannot be compared with Master sets and My binder, which go by the English card.`
    : `${cards} cannot be compared with Sets, which goes by their own set and number.`;
}

/** The prints of a card you have in the binder ([] when none is named), or null: not there. */
function inBinder({ cards, prints, owned }, cardId, byPrint) {
  if (!cards.has(cardId) || !owned.cards.has(cardId)) return null;
  const chosen = chosenKeys({ cards: new Set([cardId]), prints }).get(cardId) || [];
  const stateOf = placeStates({ owned }, true);
  const have = chosen.filter(k => stateOf(cardId, k) === 'owned');
  if (!byPrint || !chosen.length || have.length) return have;
  return chosen.some(k => stateOf(cardId, k) === 'unnamed') ? [] : null;
}

/**
 * @param {string} cardId 'DE_sv03.5-199'
 * @param {'master'|'set'|'tms'} here the collection that is being looked at
 * @param {{master, set, tms}} lists {cards, prints} of each; `tms` also {owned}
 * @param {{setName:(setId:string, badge:string)=>string, byPrint:boolean}} by
 *   `byPrint`: whether prints are tracked
 * @returns {{places:string[], note:string|null}}
 */
export function alsoIn(cardId, here, lists, { setName, byPrint }) {
  const badge = cardId.slice(0, cardId.indexOf('_'));
  const apart = cannotCompare(badge);
  const places = [];
  const add = (name, keys) => places.push(keys.length ? `${name} (${keys.map(k => printOfKey(k).label).join(', ')})` : name);
  const ticked = ({ cards, prints }) =>
    cards.has(cardId) &&
    [...prints]
      .map(splitPrintId)
      .filter(p => p.cardId === cardId)
      .map(p => p.key);

  if (here !== 'set' && !apart) {
    const keys = ticked(lists.set);
    if (keys) add(setName(cardId.slice(badge.length + 1, cardId.lastIndexOf('-')), badge), keys);
  }
  if (here === 'set' && apart) return { places, note: compareNote(badge, here) };
  if (here !== 'master') {
    const keys = ticked(lists.master);
    if (keys) add('Master sets', keys);
  }
  if (here !== 'tms') {
    const keys = inBinder(lists.tms, cardId, byPrint);
    if (keys) add('My binder', keys);
  }
  return { places, note: compareNote(badge, here) };
}

/** The setting as stored: true, false, or null while nobody has answered. */
export const readAlsoIn = v => (v === 'on' ? true : v === 'off' ? false : null);
