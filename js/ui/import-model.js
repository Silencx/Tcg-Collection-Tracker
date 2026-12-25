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
  CHKSTORE,
  POKESTORE,
  FILTERSTORE,
  SORTSTORE,
  MODESTORE,
  TMSSTORE,
  TMSFILTERSTORE,
  TMSCACHESTORE,
  SETTARGETSTORE,
  SETCHKSTORE,
  SETPICKERSTORE,
  PALETTE_KEY,
  SETNAVSTORE,
  CHKPRINTSTORE,
  SETCHKPRINTSTORE,
  TMSPRINTSTORE,
  PRINTVIEWSTORE,
  STANDINSTORE,
  PRICECURSTORE,
  HOMEVIEWSTORE,
  LASTPLACESTORE,
  BACKUPSTORE,
  BACKUP_VERSION,
} from '../config.js';
import { migrateIdToken } from '../api/id-migration.js';
import { migratePrintId, prunePrints } from './prints-model.js';

export const EXPORT_TOOL = 'pokemon-master-set-tool';

/** Each print store beside the card checklist it belongs to (prints-model.js, rule one). */
export const PRINT_STORES = [
  [CHKPRINTSTORE, CHKSTORE],
  [SETCHKPRINTSTORE, SETCHKSTORE],
  [TMSPRINTSTORE, TMSSTORE],
];
/** The user's ticks. A backup without one of these had none, so importing it clears it. */
export const TICK_STORES = PRINT_STORES.flatMap(([prints, cards]) => [cards, prints]);

const NAME_LISTS = [POKESTORE, FILTERSTORE, TMSFILTERSTORE];
const PALETTE_RE = /^(palette-[\w-]{1,40})?$/;
const PLAIN = [
  ...[SORTSTORE, MODESTORE, SETTARGETSTORE, SETNAVSTORE, PRINTVIEWSTORE, STANDINSTORE, PRICECURSTORE],
  ...[HOMEVIEWSTORE, BACKUPSTORE],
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

function isJsonObject(raw) {
  try {
    const v = JSON.parse(raw);
    return !!v && typeof v === 'object' && !Array.isArray(v);
  } catch {
    return false;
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
 * @returns {{error:string} | {writes:[string,string][], clear:string[], cards:number}}
 *   `writes` has the ticks first and the card cache last, so if space runs out it is not
 *   the ticks that go missing. `clear` = tick stores this backup does not have.
 */
export function readBackup(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { error: 'that file is not valid JSON.' };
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

  const lists = new Map();
  for (const key of TICK_STORES) {
    if (!has(key)) continue;
    const ids = parseArray(raw(key));
    if (!ids) return { error: `the file is damaged ("${key}" cannot be read).` };
    lists.set(key, strings(ids));
  }

  const writes = [];
  let cards = 0;
  for (const [printKey, cardKey] of PRINT_STORES) {
    const ids = [...new Set((lists.get(cardKey) || []).map(migrateIdToken))];
    cards += ids.length;
    if (has(cardKey)) writes.push([cardKey, JSON.stringify(ids)]);
    if (has(printKey)) {
      const prints = prunePrints(lists.get(printKey).map(migratePrintId), new Set(ids));
      writes.push([printKey, JSON.stringify(prints)]);
    }
  }
  for (const key of NAME_LISTS) {
    const list = has(key) && parseArray(raw(key));
    if (list) writes.push([key, JSON.stringify(strings(list))]);
  }
  for (const key of PLAIN) if (typeof raw(key) === 'string') writes.push([key, raw(key)]);
  if (typeof raw(PALETTE_KEY) === 'string' && PALETTE_RE.test(raw(PALETTE_KEY))) writes.push([PALETTE_KEY, raw(PALETTE_KEY)]);
  if (has(SETPICKERSTORE) && isJsonObject(raw(SETPICKERSTORE))) writes.push([SETPICKERSTORE, raw(SETPICKERSTORE)]);
  if (has(LASTPLACESTORE) && parseArray(raw(LASTPLACESTORE))) writes.push([LASTPLACESTORE, raw(LASTPLACESTORE)]);
  if (has(TMSCACHESTORE)) writes.push([TMSCACHESTORE, JSON.stringify(readCardCache(raw(TMSCACHESTORE)))]);

  return { writes, clear: TICK_STORES.filter(key => !has(key)), cards };
}
