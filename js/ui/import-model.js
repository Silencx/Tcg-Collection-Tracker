// =============================================================================
// ui/import-model.js — reading a backup file, DOM-free.
//
// readBackup() checks the WHOLE file and returns what to write; ui/io.js writes it. So a file
// that is no backup is refused before anything on this device has changed.
//
// A collection of which one list is damaged is left out, and named: its cards, their versions
// and what it is made of belong together, so nothing of it is written, and nothing cleared.
// Only when this device has nothing of that collection, the lists of it that can be read come.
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
  SETCHKSTORE,
  SETCHKPRINTSTORE,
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
 * @param {string[]} [without] the card lists of the collections to leave out
 */
export function describeLists(listOf, byPrint, msets = [], binders = [], without = []) {
  const read = ({ cards, prints }) => ({ cards: new Set(listOf(cards)), prints: new Set(listOf(prints)) });
  return collectionsWith(msets, binders)
    .filter(({ ticks }) => !without.includes(ticks.cards))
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

/** Can what a master set or binder is made of be read? A record is an object, the first set's Pokémon a list. */
const readable = (key, raw) => !!(key === POKESTORE ? parseArray(raw) : parsedObject(raw));

/** My binder's card cache: [[pokeName, cards[], readAt], …], entries of another shape left out. */
function readCardCache(raw) {
  const pairs = (parseArray(raw) || []).filter(p => Array.isArray(p) && typeof p[0] === 'string' && Array.isArray(p[1]));
  return pairs.map(([name, cards, readAt]) => [
    name,
    cards.filter(c => c && typeof c.id === 'string').map(c => ({ ...c, id: migrateIdToken(c.id) })),
    Number(readAt) || 0,
  ]);
}

const NOT_A_BACKUP = { error: 'this is not a backup file of this app.' };

/** The keys in a file's text, or why it cannot be used. @returns {{keys:object}|{error:string}} */
function openFile(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return NOT_A_BACKUP;
  }
  if (!payload || payload.tool !== EXPORT_TOOL || !payload.keys || typeof payload.keys !== 'object') return NOT_A_BACKUP;
  // It may hold lists this version does not know, and would drop without a word.
  if (Number(payload.schemaVersion) > BACKUP_VERSION) {
    return { error: 'this backup was made by a newer version of the app. Reload this page, then try again.' };
  }
  return { keys: payload.keys };
}

/**
 * Read the tick lists of a file, collection by collection.
 * @param {object} keys the file's
 * @param {string[][]} collections the storage keys of each: what it is made of, then its lists,
 *   the one with its cards first
 * @returns {{lists:Map<string, string[]>, damaged:Array<{keys:string[], cards:string, bad:string[]}>}}
 */
function readLists(keys, collections) {
  const lists = new Map(),
    damaged = [];
  for (const { made, ticks } of collections) {
    const bad = made.filter(key => Object.hasOwn(keys, key) && !readable(key, keys[key]));
    for (const key of ticks) {
      if (!Object.hasOwn(keys, key)) continue;
      const ids = parseArray(keys[key]);
      if (ids) lists.set(key, strings(ids));
      else bad.push(key);
    }
    if (bad.length) damaged.push({ keys: [...made, ...ticks], cards: ticks[0], bad });
  }
  return { lists, damaged };
}

/**
 * @param {string} text the chosen file
 * @param {(key:string) => boolean} [isHere] does this device have something under this key?
 * @returns {{error:string} | {writes:[string,string][], clear:string[], holds:string,
 *   damaged:{names:string[], stays:boolean}|null, extra:{msets:string[], binders:string[]}}}
 *   `writes` has the ticks first and the card cache last, so if space runs out it is not
 *   the ticks that go missing. `clear` = tick stores this backup does not have.
 *   `holds` says what is in it (describeLists), `extra` are the ids of the Master sets and
 *   binders in it besides the first: whoever writes it also removes the ones it does not have.
 *   `damaged` names the collections that are not restored, or only in part; `stays`: this
 *   device has some of them.
 */
export function readBackup(text, isHere = () => false) {
  const file = openFile(text);
  if (file.error) return file;
  const has = key => Object.hasOwn(file.keys, key);
  const raw = key => file.keys[key];

  const extra = extraIds(Object.keys(file.keys));
  const extraB = extraBinders(Object.keys(file.keys));
  const listKeys = pairs => pairs.flatMap(p => [p.cards, p.prints]);
  const pairs = [...LIST_PAIRS, ...extra.map(tickKeys), ...extraB.map(binderListKeys).flatMap(k => [k.ticks, k.owned])];
  const { lists, damaged } = readLists(file.keys, [
    { made: [], ticks: [SETCHKSTORE, SETCHKPRINTSTORE] },
    ...[MAIN, ...extra].map(id => ({ made: [recordKey(id), ...(id === MAIN ? [POKESTORE] : [])], ticks: listKeys([tickKeys(id)]) })),
    ...[MAIN, ...extraB].map(id => ({ made: [binderKey(id)], ticks: listKeys(Object.values(binderListKeys(id))) })),
  ]);
  if (damaged.length && ![...lists.values()].some(ids => ids.length)) {
    return { error: 'the file is damaged: none of its lists can be read.' };
  }
  // Left out as a whole: without its cards there is nothing to restore, and what is here stays.
  const out = damaged.filter(d => d.bad.includes(d.cards) || d.keys.some(isHere));
  const skip = new Set([
    ...out.flatMap(d => (d.cards === tickKeys(MAIN).cards ? [...d.keys, FILTERSTORE] : d.keys)),
    ...damaged.flatMap(d => d.bad),
  ]);
  const comes = key => has(key) && !skip.has(key);

  const writes = [];
  const kept = new Map(); // storage key → the list as it will be written
  for (const { cards: cardKey, prints: printKey } of pairs) {
    const ids = [...new Set((lists.get(cardKey) || []).map(migrateIdToken))];
    kept.set(cardKey, ids);
    if (comes(cardKey)) writes.push([cardKey, JSON.stringify(ids)]);
    if (comes(printKey)) {
      const prints = prunePrints(lists.get(printKey).map(migratePrintId), new Set(ids));
      kept.set(printKey, prints);
      writes.push([printKey, JSON.stringify(prints)]);
    }
  }
  const view = raw(PRINTVIEWSTORE);
  const records = new Map([MAIN, ...extra].filter(id => has(recordKey(id))).map(id => [id, readMset(parsedObject(raw(recordKey(id))))]));
  // The record makes the set: one that cannot be read is written empty, or its ticks would belong to nothing.
  const recordComes = id => comes(recordKey(id)) || (id !== MAIN && comes(tickKeys(id).cards));
  for (const [id, set] of records) if (recordComes(id)) writes.push([recordKey(id), JSON.stringify(set)]);
  const pokes = has(POKESTORE) ? parseArray(raw(POKESTORE)) || [] : [];
  const first = msetName(readMset({ ...records.get(MAIN), pokes }));
  const isBad = cards => damaged.some(d => d.cards === cards);
  const hasFirst = has(POKESTORE) || kept.get(tickKeys(MAIN).cards)?.length || isBad(tickKeys(MAIN).cards);
  const msets = [...(hasFirst ? [{ id: MAIN, name: first }] : []), ...extra.map(id => ({ id, name: msetName(records.get(id)) }))];
  const hasFirstBinder = has(binderListKeys(MAIN).ticks.cards) || has(binderKey(MAIN)) || isBad(binderListKeys(MAIN).ticks.cards);
  const binders = [...(hasFirstBinder ? [MAIN] : []), ...extraB].map(id => ({ id, ...readBinder(parsedObject(raw(binderKey(id)))) }));
  const binderComes = id => comes(binderKey(id)) || (id !== MAIN && comes(binderListKeys(id).ticks.cards));
  for (const { id, name, made } of binders)
    if (has(binderKey(id)) && binderComes(id)) writes.push([binderKey(id), JSON.stringify({ name, made })]);
  const byPrint = isValidPrintView(view) && view !== 'off';
  const holds = describeLists(
    key => kept.get(key) || [],
    byPrint,
    msets,
    binders,
    out.map(d => d.cards),
  );
  writes.push(...readSettings(raw, comes));

  const clear = [...listKeys(pairs), recordKey(MAIN), binderKey(MAIN)].filter(key => !has(key) && !skip.has(key));
  const named = collectionsWith(msets, binders).filter(({ ticks }) => isBad(ticks.cards));
  const names = named.map(({ name, ticks }) => (out.some(d => d.cards === ticks.cards) ? name : `part of ${name}`));
  const isDamaged = damaged.length ? { names, stays: out.some(d => d.keys.some(isHere)) } : null;
  return { writes, clear, holds, damaged: isDamaged, extra: { msets: extra, binders: extraB } };
}

/** What is no list of ticks: the choices, and My binder's card cache last. @returns {[string, string][]} */
function readSettings(raw, comes) {
  const writes = [];
  for (const key of NAME_LISTS) {
    const list = comes(key) && parseArray(raw(key));
    if (list) writes.push([key, JSON.stringify(strings(list))]);
  }
  for (const key of PLAIN) if (typeof raw(key) === 'string') writes.push([key, raw(key)]);
  if (typeof raw(PALETTE_KEY) === 'string' && PALETTE_RE.test(raw(PALETTE_KEY))) writes.push([PALETTE_KEY, raw(PALETTE_KEY)]);
  if (comes(SETPICKERSTORE) && parsedObject(raw(SETPICKERSTORE))) writes.push([SETPICKERSTORE, raw(SETPICKERSTORE)]);
  if (comes(LASTPLACESTORE) && parseArray(raw(LASTPLACESTORE))) writes.push([LASTPLACESTORE, raw(LASTPLACESTORE)]);
  if (comes(TMSCACHESTORE)) writes.push([TMSCACHESTORE, JSON.stringify(readCardCache(raw(TMSCACHESTORE)))]);
  return writes;
}
