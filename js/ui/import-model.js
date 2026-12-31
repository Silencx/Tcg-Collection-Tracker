// =============================================================================
// ui/import-model.js — reading a backup file, DOM-free.
//
// readBackup() checks the WHOLE file and returns what to write; ui/io.js writes it. So a
// damaged file is refused before anything on this device has changed.
//
// A tick is never dropped because its card is unknown here: the backup may well hold
// Pokémon this device has never shown. Ids are only moved to their current form.
// =============================================================================

import {
  POKESTORE,
  FILTERSTORE,
  SORTSTORE,
  MODESTORE,
  TMSFILTERSTORE,
  TMSCACHESTORE,
  SETTARGETSTORE,
  SETGALLERYSTORE,
  SETPICKERSTORE,
  PALETTE_KEY,
  SETNAVSTORE,
  PRINTVIEWSTORE,
  STANDINSTORE,
  POKENAMESTORE,
  CARDGLOWSTORE,
  PRICECURSTORE,
  PRICEKINDSTORE,
  HOMEVIEWSTORE,
  SETUPSTORE,
  LASTPLACESTORE,
  BACKUPSTORE,
  BINDERSORTSTORE,
  LISTVIEWSTORE,
  MSETORDERSTORE,
  ALSOINSTORE,
  TMSOWNEDSTORE,
  BACKUP_VERSION,
  isValidPrintView,
} from '../config.js';
import { LIST_PAIRS, collectionsWith } from '../collections.js';
import { binderKey, binderListKeys, extraBinders, readBinder } from '../binders.js';
import { MAIN, extraIds, recordKey, tickKeys } from '../msets.js';
import { migrateIdToken } from '../api/id-migration.js';
import { binderCount } from './binder-model.js';
import { msetName, readMset } from './mset-model.js';
import { migratePrintId, prunePrints } from './prints-model.js';

export const EXPORT_TOOL = 'pokemon-master-set-tool';

/** The user's ticks. A backup without one of these had none, so importing it clears it. */
export const TICK_STORES = LIST_PAIRS.flatMap(({ cards, prints }) => [cards, prints]);

/** The version a backup needs: the oldest app that can read all of it (config.BACKUP_VERSION). */
export function backupVersion(keys) {
  if (extraBinders(Object.keys(keys)).length || Object.hasOwn(keys, binderKey(MAIN))) return 4;
  // An older app would drop the other sets, and what the first one has besides Pokémon.
  if (extraIds(Object.keys(keys)).length || Object.hasOwn(keys, recordKey(MAIN))) return 3;
  return Object.hasOwn(keys, TMSOWNEDSTORE) ? 2 : 1;
}

/**
 * What a set of stored lists holds, collection by collection: "Master sets 120, Sets 80,
 * My binder 12 of 40". Never one total: they are not one collection.
 * @param {(key:string)=>Iterable<string>} listOf the list under a storage key
 * @param {boolean} byPrint whether the binder counts chosen prints, as its page does
 * @param {Array<{id:string, name:string}>} [msets] with more than one Master set each is named
 * @param {Array<{id:string, name:string}>} [binders] and so with binders
 */
export function describeLists(listOf, byPrint, msets = [], binders = []) {
  const read = ({ cards, prints }) => ({ cards: new Set(listOf(cards)), prints: new Set(listOf(prints)) });
  return collectionsWith(msets, binders)
    .map(({ name, ticks, owned }) => {
      if (!owned) return `${name} ${new Set(listOf(ticks.cards)).size}`;
      const n = binderCount({ ...read(ticks), owned: read(owned) }, byPrint);
      return `${name} ${n.owned} of ${n.total}`;
    })
    .join(', ');
}

const NAME_LISTS = [POKESTORE, FILTERSTORE, TMSFILTERSTORE, SETGALLERYSTORE];
const PALETTE_RE = /^(palette-[\w-]{1,40})?$/;
const PLAIN = [
  ...[SORTSTORE, MODESTORE, SETTARGETSTORE, SETNAVSTORE, PRINTVIEWSTORE, STANDINSTORE, PRICECURSTORE, PRICEKINDSTORE],
  ...[HOMEVIEWSTORE, SETUPSTORE, BACKUPSTORE, BINDERSORTSTORE, LISTVIEWSTORE, MSETORDERSTORE, ALSOINSTORE, CARDGLOWSTORE],
  POKENAMESTORE,
];

const strings = list => list.filter(x => typeof x === 'string');

/** @returns {any[]|null} the array in `raw`, or null when it holds anything else */
function parseArray(raw) {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** @returns {object|null} */
function parsedObject(raw) {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** My binder's card cache: [[pokeName, cards[], readAt], …], entries of another shape left out. */
function readCardCache(raw) {
  const pairs = (parseArray(raw) || []).filter(p => Array.isArray(p) && typeof p[0] === 'string' && Array.isArray(p[1]));
  return pairs.map(([name, cards, readAt]) => [
    name,
    cards.filter(c => c && typeof c.id === 'string').map(c => ({ ...c, id: migrateIdToken(c.id) })),
    Number(readAt) || 0,
  ]);
}

/**
 * @param {string} text the chosen file
 * @returns {{error:string} | {writes:[string,string][], clear:string[], holds:string,
 *   extra:{msets:string[], binders:string[]}}}
 *   `writes` has the ticks first and the card cache last, so if space runs out it is not
 *   the ticks that go missing. `clear` = tick stores this backup does not have.
 *   `holds` says what is in it (describeLists), `extra` are the ids of the Master sets and
 *   binders in it besides the first: whoever writes it also removes the ones it does not have.
 */
export function readBackup(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { error: 'this is not a backup file of this app.' };
  }
  if (!payload || payload.tool !== EXPORT_TOOL || !payload.keys || typeof payload.keys !== 'object') {
    return { error: 'this is not a backup file of this app.' };
  }
  // It may hold lists this version does not know, and would drop without a word.
  if (Number(payload.schemaVersion) > BACKUP_VERSION) {
    return { error: 'this backup was made by a newer version of the app. Reload this page, then try again.' };
  }
  const has = key => Object.hasOwn(payload.keys, key);
  const raw = key => payload.keys[key];

  const extra = extraIds(Object.keys(payload.keys));
  const extraB = extraBinders(Object.keys(payload.keys));
  const pairs = [...LIST_PAIRS, ...extra.map(tickKeys), ...extraB.map(binderListKeys).flatMap(k => [k.ticks, k.owned])];
  const lists = new Map();
  for (const key of pairs.flatMap(p => [p.cards, p.prints])) {
    if (!has(key)) continue;
    const ids = parseArray(raw(key));
    if (!ids) return { error: `the file is damaged ("${key}" cannot be read).` };
    lists.set(key, strings(ids));
  }

  const writes = [];
  const kept = new Map(); // storage key → the list as it will be written
  for (const { cards: cardKey, prints: printKey } of pairs) {
    const ids = [...new Set((lists.get(cardKey) || []).map(migrateIdToken))];
    kept.set(cardKey, ids);
    if (has(cardKey)) writes.push([cardKey, JSON.stringify(ids)]);
    if (has(printKey)) {
      const prints = prunePrints(lists.get(printKey).map(migratePrintId), new Set(ids));
      kept.set(printKey, prints);
      writes.push([printKey, JSON.stringify(prints)]);
    }
  }
  const view = raw(PRINTVIEWSTORE);
  const records = new Map([MAIN, ...extra].filter(id => has(recordKey(id))).map(id => [id, readMset(parsedObject(raw(recordKey(id))))]));
  for (const [id, set] of records) writes.push([recordKey(id), JSON.stringify(set)]);
  const pokes = has(POKESTORE) ? parseArray(raw(POKESTORE)) || [] : [];
  const first = msetName(readMset({ ...records.get(MAIN), pokes }));
  const hasFirst = has(POKESTORE) || kept.get(tickKeys(MAIN).cards)?.length;
  const msets = [...(hasFirst ? [{ id: MAIN, name: first }] : []), ...extra.map(id => ({ id, name: msetName(records.get(id)) }))];
  const hasFirstBinder = has(binderListKeys(MAIN).ticks.cards) || has(binderKey(MAIN));
  const binders = [...(hasFirstBinder ? [MAIN] : []), ...extraB].map(id => ({ id, ...readBinder(parsedObject(raw(binderKey(id)))) }));
  for (const { id, name, made } of binders) if (has(binderKey(id))) writes.push([binderKey(id), JSON.stringify({ name, made })]);
  const holds = describeLists(key => kept.get(key) || [], isValidPrintView(view) && view !== 'off', msets, binders);
  for (const key of NAME_LISTS) {
    const list = has(key) && parseArray(raw(key));
    if (list) writes.push([key, JSON.stringify(strings(list))]);
  }
  for (const key of PLAIN) if (typeof raw(key) === 'string') writes.push([key, raw(key)]);
  if (typeof raw(PALETTE_KEY) === 'string' && PALETTE_RE.test(raw(PALETTE_KEY))) writes.push([PALETTE_KEY, raw(PALETTE_KEY)]);
  if (has(SETPICKERSTORE) && parsedObject(raw(SETPICKERSTORE))) writes.push([SETPICKERSTORE, raw(SETPICKERSTORE)]);
  if (has(LASTPLACESTORE) && parseArray(raw(LASTPLACESTORE))) writes.push([LASTPLACESTORE, raw(LASTPLACESTORE)]);
  if (has(TMSCACHESTORE)) writes.push([TMSCACHESTORE, JSON.stringify(readCardCache(raw(TMSCACHESTORE)))]);

  const clear = [...pairs.flatMap(p => [p.cards, p.prints]), recordKey(MAIN), binderKey(MAIN)].filter(key => !has(key));
  return { writes, clear, holds, extra: { msets: extra, binders: extraB } };
}
