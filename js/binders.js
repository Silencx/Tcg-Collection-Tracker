// =============================================================================
// binders.js — where the binders are stored. No state, no DOM. As msets.js, for binders.
//
// The first one is 'main'. It keeps the storage keys from when there was only one, so nobody's
// cards had to move. Every binder has two pairs of lists, the cards you chose and those of them
// you have, and a record with its name. For the first one the record is only there when it was
// renamed, or made while there was no binder.
// =============================================================================

import * as storage from './storage.js';
import { TMSSTORE, TMSPRINTSTORE, TMSOWNEDSTORE, TMSOWNEDPRINTSTORE } from './config.js';
import { MAIN, newId } from './msets.js';
import { tidyName } from './ui/mset-model.js';

const RECORD = 'tcgBinder_';
const ID_RE = /^[a-z0-9]{1,20}$/;
export const FIRST_NAME = 'My binder';

/** @typedef {{name:string, made:number}} Binder */

export const binderKey = id => RECORD + id;

/** The storage keys of a binder's lists: `ticks` the cards you chose, `owned` those you have. */
export const binderListKeys = id =>
  id === MAIN
    ? { ticks: { cards: TMSSTORE, prints: TMSPRINTSTORE }, owned: { cards: TMSOWNEDSTORE, prints: TMSOWNEDPRINTSTORE } }
    : {
        ticks: { cards: `tcgBinderPick_${id}`, prints: `tcgBinderPickPrints_${id}` },
        owned: { cards: `tcgBinderChk_${id}`, prints: `tcgBinderPrints_${id}` },
      };

/** The id in a record's key, or null for any other key. */
export function idOfBinder(key) {
  const id = key?.startsWith(RECORD) ? key.slice(RECORD.length) : '';
  return ID_RE.test(id) ? id : null;
}

/** The binders besides the first in a list of keys, a backup's for one. */
export const extraBinders = keys => [...new Set(keys.map(idOfBinder).filter(id => id && id !== MAIN))];

export const binderExists = id => storage.has(binderKey(id)) || (id === MAIN && storage.has(TMSSTORE));

/** A stored or restored record, with what cannot be read left out. @returns {Binder} */
export function readBinder(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return { name: tidyName(typeof r.name === 'string' ? r.name : '') || FIRST_NAME, made: Number(r.made) || 0 };
}

export const storedBinder = id => readBinder(storage.getJSON(binderKey(id), null));
export const binderName = id => storedBinder(id).name;

/** @returns {boolean} false when it did not fit; storage.js has told the user then */
export const writeBinder = (id, { name, made }) => storage.setJSON(binderKey(id), { name, made });

/** Every binder there is, the first one first and then in the order they were made. */
export function binderIds() {
  const others = extraBinders(storage.keys(RECORD)).map(id => [id, storedBinder(id).made]);
  others.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  return [...(binderExists(MAIN) ? [MAIN] : []), ...others.map(([id]) => id)];
}

export const freeBinderId = () => (binderExists(MAIN) ? newId(binderExists) : MAIN);

/** All keys of one binder. */
export function keysOfBinder(id) {
  const { ticks, owned } = binderListKeys(id);
  return [binderKey(id), ticks.cards, ticks.prints, owned.cards, owned.prints];
}
