// =============================================================================
// api/themes.js — the illustrators, rarities and names Master sets are searched and made
// by: data/themes.json (tools/build-themes.mjs) and the English card list. Loaded when a
// set or a search needs them.
// =============================================================================

import { DIGITAL_SERIES } from '../config.js';
import { allEnglishRows } from './catalog.js';
import { catalogCard, rowDexIds } from './catalog-model.js';
import { jsonFiles } from './json-files.js';
import { getSeries } from './providers/snapshot.js';
import { inParts, readThemes } from './themes-model.js';

const load = jsonFiles(new URL('../../data/', import.meta.url));

let themes = null;

/** The file as it is now, without waiting: null until loadThemes has been. */
export const themesNow = () => themes;

/** @returns {Promise<object|null>} null when it could not be loaded */
export async function loadThemes() {
  themes ||= readThemes(await load('themes.json'));
  return themes;
}

/**
 * Every English card you can own, once: {id, name, row}.
 * @returns {Promise<Array<{id:string, name:string, row:Array}>|null>}
 */
export async function englishCards() {
  const [rows, { setSeries }] = await Promise.all([allEnglishRows(), getSeries()]);
  if (!rows) return null;
  return [...rows].filter(([, r]) => !DIGITAL_SERIES.has(setSeries[r[0]])).map(([id, row]) => ({ id, name: row[2], row }));
}

/**
 * The English cards of some parts, in tcgdex.getCards' shape.
 * @param {[string,string][]} parts
 * @param {{setSeries:object, dexByName:Map<string, number>}} by
 * @returns {Promise<Array|null>} null: a list these need could not be loaded
 */
export async function getPartCards(parts, { setSeries, dexByName }) {
  const [file, cards] = await Promise.all([loadThemes(), englishCards()]);
  if (!cards || (!file && parts.some(([kind]) => kind !== 'word'))) return null;
  const nameOf = new Map([...dexByName].map(([name, dex]) => [dex, name]));
  return cards.filter(c => inParts(parts, c, file)).map(c => catalogCard(c.row, { species: nameOf.get(rowDexIds(c.row)[0]), setSeries }));
}
