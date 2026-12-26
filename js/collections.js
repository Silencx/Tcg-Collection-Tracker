// =============================================================================
// collections.js — the collections, and the stored lists each one is made of. DOM-free.
//
// Backup, restore and the restore question read this table, so a collection added here is in
// all three. The lists of different collections are never joined: one card cannot be in two
// places at once.
// =============================================================================

import { binderListKeys } from './binders.js';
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

const msetCollection = ({ id, name }) => ({ name: `Master set “${name}”`, ticks: tickKeys(id) });
const binderCollection = ({ id, name }) => ({ name: `Binder “${name}”`, ...binderListKeys(id) });

/**
 * The table with every Master set and every binder in it, each a collection of its own.
 * @param {Array<{id:string, name:string}>} msets the first one ('main') included, if it is there
 * @param {Array<{id:string, name:string}>} [binders] the same
 */
export function collectionsWith(msets, binders = []) {
  const [master, sets, binder] = COLLECTIONS;
  const all = (list, one, make) => (list.some(x => x.id !== MAIN) ? list.map(make) : [one]);
  return [...all(msets, master, msetCollection), sets, ...all(binders, binder, binderCollection)];
}

/** Every card list with its prints, without the Master sets and binders after the first. */
export const LIST_PAIRS = COLLECTIONS.flatMap(c => [c.ticks, c.owned].filter(Boolean));
