// =============================================================================
// msets.js — where the Master sets are stored. No state, no DOM.
//
// The first one is 'main'. It keeps the storage keys from when there was only one, so nobody's
// ticks had to move. Every other set has an id of its own and three keys: the record (name,
// Pokémon, parts, languages, order), its ticks and its prints. One key per set, not one list of
// sets: two tabs that each make a set then cannot write over each other.
// =============================================================================

import * as storage from './storage.js';
import { CHKSTORE, CHKPRINTSTORE, POKESTORE, FILTERSTORE, DEFAULT_POKEMON } from './config.js';
import { readMset } from './ui/mset-model.js';

export const MAIN = 'main';
const RECORD = 'tcgMset_';
const CARDS = 'tcgMsetChk_';
const PRINTS = 'tcgMsetPrints_';
const ID_RE = /^[a-z0-9]{1,20}$/;

export const recordKey = id => RECORD + id;

/** The storage keys of a set's ticks. */
export const tickKeys = id => (id === MAIN ? { cards: CHKSTORE, prints: CHKPRINTSTORE } : { cards: CARDS + id, prints: PRINTS + id });

/** The id in a record's key, or null for any other key. */
export function idOfRecord(key) {
  const id = key?.startsWith(RECORD) ? key.slice(RECORD.length) : '';
  return ID_RE.test(id) ? id : null;
}

/** The set a storage key says something about besides ticks, or null. */
export const idOfDefinition = key => (key === POKESTORE || key === FILTERSTORE ? MAIN : idOfRecord(key));

const idsIn = keys => keys.map(idOfRecord).filter(id => id && id !== MAIN);

/** The other sets in a list of keys, a backup's for one. */
export const extraIds = keys => [...new Set(idsIn(keys))];

const parsed = key => storage.getJSON(key, null);
const listAt = key => {
  const v = parsed(key);
  return Array.isArray(v) ? v : null;
};

/** 'main' exists once something was chosen or ticked in it; until then there is only an example. */
export function msetExists(id) {
  if (id !== MAIN) return storage.has(recordKey(id));
  return storage.has(POKESTORE) || !!listAt(CHKSTORE)?.length;
}

/** @returns {import('./ui/mset-model.js').Mset} */
export function readStored(id) {
  const record = parsed(recordKey(id));
  if (id !== MAIN) return readMset(record);
  // The Pokémon and languages of the first set are where they always were. Until someone has
  // chosen, the example stands there.
  return readMset({ ...record, pokes: listAt(POKESTORE) || DEFAULT_POKEMON, langs: listAt(FILTERSTORE) || ['EN'] });
}

/** @returns {boolean} false when it did not fit; storage.js has told the user then */
export function writeStored(id, { name, pokes, parts, langs, cameos, order, made }) {
  const on = { ...(cameos && { cameos }), ...(order && { order }) }; // only what is on or chosen
  if (id !== MAIN) return storage.setJSON(recordKey(id), { name, pokes, parts, langs, made, ...on });
  const ok = storage.setJSON(POKESTORE, pokes) && storage.setJSON(FILTERSTORE, langs);
  if (name || parts.length || cameos || order) return storage.setJSON(recordKey(MAIN), { name, parts, ...on }) && ok;
  storage.remove(recordKey(MAIN));
  return ok;
}

/** Every set there is, the first one first and then in the order they were made. */
export function msetIds() {
  const others = extraIds(storage.keys('tcg')).map(id => [id, readStored(id).made]);
  others.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  return [...(msetExists(MAIN) ? [MAIN] : []), ...others.map(([id]) => id)];
}

/** An id that is not taken. */
export function newId(taken) {
  for (;;) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!taken(id)) return id;
  }
}

export const freeId = () => (msetExists(MAIN) ? newId(msetExists) : MAIN);

/** All keys of one set. */
export function keysOfMset(id) {
  const { cards, prints } = tickKeys(id);
  return [recordKey(id), cards, prints, ...(id === MAIN ? [POKESTORE, FILTERSTORE] : [])];
}
