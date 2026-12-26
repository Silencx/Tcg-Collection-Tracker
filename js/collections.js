// =============================================================================
// collections.js — the collections, and the stored lists each one is made of. DOM-free.
//
// Backup, restore and the restore question read this table, so a collection added here is in
// all three. The lists of different collections are never joined: one card cannot be in two
// places at once.
// =============================================================================

import { MAIN, tickKeys } from './msets.js';
import {
  CHKSTORE,
  CHKPRINTSTORE,
  SETCHKSTORE,
  SETCHKPRINTSTORE,
  TMSSTORE,
  TMSPRINTSTORE,
  TMSOWNEDSTORE,
  TMSOWNEDPRINTSTORE,
} from './config.js';

/**
 * @typedef {{cards:string, prints:string}} Pair the storage keys of a card list and its prints
 * @type {Array<{name:string, ticks:Pair, owned?:Pair}>} `ticks`: the cards you have. With
 *   `owned` they are the cards you chose instead, and `owned` the ones you have.
 */
export const COLLECTIONS = [
  { name: 'Master sets', ticks: { cards: CHKSTORE, prints: CHKPRINTSTORE } },
  { name: 'Sets', ticks: { cards: SETCHKSTORE, prints: SETCHKPRINTSTORE } },
  { name: 'My binder', ticks: { cards: TMSSTORE, prints: TMSPRINTSTORE }, owned: { cards: TMSOWNEDSTORE, prints: TMSOWNEDPRINTSTORE } },
];

/** One more Master set, for collectionsWith. */
const msetCollection = ({ id, name }) => ({ name: `Master set “${name}”`, ticks: tickKeys(id) });

/**
 * The table with every Master set in it, each a collection of its own.
 * @param {Array<{id:string, name:string}>} msets the first one ('main') included, if it is there
 */
export function collectionsWith(msets) {
  if (!msets.some(m => m.id !== MAIN)) return COLLECTIONS;
  return [...msets.map(msetCollection), ...COLLECTIONS.slice(1)];
}

/** Every card list with its prints, without the Master sets after the first. */
export const LIST_PAIRS = COLLECTIONS.flatMap(c => [c.ticks, c.owned].filter(Boolean));
