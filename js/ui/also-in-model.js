// =============================================================================
// ui/also-in-model.js — "Also in: 151 (Reverse holo) · My binder", DOM-free.
//
// Names the other collections a card is ticked in. It only reads: the collections stay
// separate. In a binder a card counts when you have it. One you only chose is a wish.
// =============================================================================

import { chosenKeys, placeStates } from './binder-model.js';
import { printOfKey, splitPrintId } from './prints-model.js';

/** The prints of a card you have in the binder ([] when none is named), or null: not there. */
function inBinder({ cards, prints, owned }, cardId, byPrint) {
  if (!cards.has(cardId) || !owned.cards.has(cardId)) return null;
  const chosen = chosenKeys({ cards: new Set([cardId]), prints }).get(cardId) || [];
  const stateOf = placeStates({ owned }, true);
  const have = chosen.filter(k => stateOf(cardId, k) === 'owned');
  if (!byPrint || !chosen.length || have.length) return have;
  return chosen.some(k => stateOf(cardId, k) === 'unnamed') ? [] : null;
}

/** What a list is called next to others; `of` is how many of its kind there are. */
export const masterLabel = (name, of) => (of > 1 ? `Master set “${name}”` : 'Master sets');
export const binderLabel = (name, of) => (of > 1 ? `Binder “${name}”` : name);

/**
 * What search says under a card: the lists you own it in, and those it is still missing in.
 * @param {{owned:string[], missing:string[], unsure?:string[]}} lists `unsure`: a binder that
 *   does not know yet which of its cards you have
 * @returns {string[]} one line each
 */
export function statusLines({ owned, missing, unsure = [] }) {
  const lines = [
    ['Owned in', owned],
    ['Missing in', missing],
    ['In', unsure],
  ];
  const said = lines.filter(([, names]) => names.length).map(([what, names]) => `${what}: ${names.join(' · ')}`);
  return said.length ? said : ['Not in your lists'];
}

/**
 * @param {string} cardId 'DE_sv03.5-199'
 * @param {string} here the collection that is being looked at: 'set', 'master:<id>' or 'tms:<id>'
 * @param {{masters, set, binders}} lists `set` is {cards, prints}; `masters` is every Master set
 *   as {id, name, cards, prints}, and `binders` every binder as the same with {owned}
 * @param {{setName:(setId:string, badge:string)=>string, byPrint:boolean}} by
 *   `byPrint`: whether prints are tracked
 * @returns {string[]}
 */
export function alsoIn(cardId, here, lists, { setName, byPrint }) {
  const badge = cardId.slice(0, cardId.indexOf('_'));
  const places = [];
  const add = (name, keys) => places.push(keys.length ? `${name} (${keys.map(k => printOfKey(k).label).join(', ')})` : name);
  const ticked = ({ cards, prints }) =>
    cards.has(cardId) &&
    [...prints]
      .map(splitPrintId)
      .filter(p => p.cardId === cardId)
      .map(p => p.key);

  if (here !== 'set') {
    const keys = ticked(lists.set);
    if (keys) add(setName(cardId.slice(badge.length + 1, cardId.lastIndexOf('-')), badge), keys);
  }
  for (const m of lists.masters) {
    const keys = here !== `master:${m.id}` && ticked(m);
    if (keys) add(masterLabel(m.name, lists.masters.length), keys);
  }
  for (const b of lists.binders) {
    const keys = here !== `tms:${b.id}` && inBinder(b, cardId, byPrint);
    if (keys) add(binderLabel(b.name, lists.binders.length), keys);
  }
  return places;
}

/** The setting as stored: true, false, or null while nobody has answered. */
export const readAlsoIn = v => (v === 'on' ? true : v === 'off' ? false : null);
