// =============================================================================
// collections.js — the collections, and the stored lists each one is made of. DOM-free.
//
// Backup, restore and the restore question read this table, so a collection added here is in
// all three. The lists of different collections are never joined: one card cannot be in two
// places at once.
// =============================================================================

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

/** Every card list with its prints. */
export const LIST_PAIRS = COLLECTIONS.flatMap(c => [c.ticks, c.owned].filter(Boolean));
