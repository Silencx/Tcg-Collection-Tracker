// =============================================================================
// api/themes.js — the illustrators, rarities and names Master sets are searched and made
// by: data/themes.json (tools/build-themes.mjs) and the English card list. Loaded when a
// set or a search needs them, and so is data/cameos.json (tools/build-cameos.mjs).
// =============================================================================

import { DIGITAL_SERIES } from '../config.js';
import { allEnglishRows } from './catalog.js';
import { catalogCard, rowDexIds } from './catalog-model.js';
import { jsonFiles } from './json-files.js';
import { getSeries } from './providers/snapshot.js';
import { inParts, readCameos, readThemes } from './themes-model.js';

const load = jsonFiles(new URL('../../data/', import.meta.url));

let themes = null,
  cameos = null;

/** What is loaded of both files, without waiting; null when nothing is. */
export const themesNow = () => (themes || cameos ? { ...themes, ...cameos } : null);

/** @returns {Promise<object|null>} null when it could not be loaded */
export async function loadThemes() {
  themes ||= readThemes(await load('themes.json'));
  return themes;
}

/** @returns {Promise<object|null>} null when it could not be loaded */
export async function loadCameos() {
  cameos ||= readCameos(await load('cameos.json'));
  return cameos;
}

/** The files these parts are read from. @returns {Promise<boolean>} false when one could not be loaded */
export async function loadFor(parts) {
  const need = [];
  if (parts.some(([kind]) => kind === 'artist' || kind === 'rarity')) need.push(loadThemes());
  if (parts.some(([kind]) => kind === 'cameo')) need.push(loadCameos());
  return (await Promise.all(need)).every(Boolean);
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
 * @returns {Promise<Array|null>} null: a list these need could not be loaded. A card that is there
 *   only for who is in its picture has `cameo`: their names
 */
export async function getPartCards(parts, { setSeries, dexByName }) {
  const [ready, cards] = await Promise.all([loadFor(parts), englishCards()]);
  if (!cards || !ready) return null;
  const file = themesNow(),
    cameoParts = parts.filter(([kind]) => kind === 'cameo'),
    rest = parts.filter(([kind]) => kind !== 'cameo');
  const nameOf = new Map([...dexByName].map(([name, dex]) => [dex, name]));
  return cards.flatMap(c => {
    const asked = inParts(rest, c, file),
      cameo = asked ? [] : cameoParts.filter(p => inParts([p], c, file)).map(p => p[1]);
    if (!asked && !cameo.length) return [];
    const card = catalogCard(c.row, { species: nameOf.get(rowDexIds(c.row)[0]), setSeries });
    if (!cameo.length) return [card];
    const variants = file.cameoPrints.get(c.id);
    return [{ ...card, cameo, ...(variants && { variants: structuredClone(variants) }) }];
  });
}
