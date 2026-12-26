// =============================================================================
// tools/lib/search-index.mjs — the search files (data/search/{code}.json) from the card
// lists already in data/. Pure; tools/build-search.mjs reads and writes. The app's reader is
// js/api/search-model.js, readSearchFile.
//
//   { schemaVersion, builtAt, lang, copied: {setId: 'en'|'ja'}, sets: { setId: [row, …] } }
//   row  [number, name, [dex…]?, 0?]   0: TCGdex has no scan, as in data/cat/
//        [number, name, numKey?]       Japanese; the key only where the number does not give it
//
// One card once, where data/cat/ files it under every word of its name.
// =============================================================================

import { naturalCompare } from '../../js/api/catalog-model.js';
import { jpCardRows, jpNumKey, readJpExtra } from '../../js/api/jp-model.js';
import { DIGITAL_SERIES } from '../../js/config.js';

const sortSets = sets =>
  Object.fromEntries(
    [...sets].sort(([a], [b]) => naturalCompare(a, b)).map(([id, rows]) => [id, rows.sort((x, y) => naturalCompare(x[0], y[0]))]),
  );

/**
 * One language of TCGdex's catalogue.
 * @param {Array[]} rows its shards' rows, repeats and all
 * @param {Array[]} copies the rows of its copied.json
 * @param {Map<string, number[]>} [dex] card id → Pokédex numbers, for a list whose rows have
 *   none (asian-dex.mjs)
 * @param {object} meta data/sets.json. A set it does not name in this language is left out:
 *   Sets could not show a tick on it. TCG Pocket is left out as everywhere.
 */
export function searchBody(code, rows, copies, meta, dex = null) {
  const names = meta.names?.[code] || {};
  const sets = new Map(),
    copied = {},
    seen = new Set();
  const add = ([set, number, name, , ...more], via) => {
    if (!names[set] || DIGITAL_SERIES.has(meta.setSeries?.[set]) || seen.has(`${set}-${number}`)) return;
    seen.add(`${set}-${number}`);
    if (via) copied[set] = via;
    const found = !via && dex?.get(`${set}-${number}`);
    const row = [number, name, ...(found?.length ? [found] : []), ...more.filter(x => x === 0 || Array.isArray(x))];
    (sets.get(set) || sets.set(set, []).get(set)).push(row);
  };
  for (const r of rows) add(r, null);
  for (const r of copies) add(r, r.slice(4).find(v => v === 'en' || v === 'ja') || 'en');
  return { schemaVersion: 1, builtAt: null, lang: code, copied, sets: sortSets(sets) };
}

/** The Japanese cards as the pages show them: no sealed products, no separately listed prints. */
export function searchBodyJp(rows, extra) {
  const unique = new Map(rows.map(r => [`${r[0]}|${r[4]}`, r]));
  const sets = new Map(),
    seen = new Set();
  for (const [set, number, name, , numKey] of [...jpCardRows([...unique.values()]), ...readJpExtra(extra).rows]) {
    if (seen.has(`${set}|${numKey}`)) continue;
    seen.add(`${set}|${numKey}`);
    const row = [number || '', name];
    if (jpNumKey(number, name) !== numKey) row.push(numKey);
    (sets.get(set) || sets.set(set, []).get(set)).push(row);
  }
  return { schemaVersion: 1, builtAt: null, lang: 'ja', copied: {}, sets: sortSets(sets) };
}

export const countCards = body => Object.values(body.sets).reduce((n, rows) => n + rows.length, 0);

/** The file's text: a line for each set, so that a new set is a one-line change in git. */
export function formatSearch({ sets, ...head }) {
  const lines = Object.entries(sets).map(([id, rows]) => `${JSON.stringify(id)}:${JSON.stringify(rows)}`);
  return `${JSON.stringify(head).slice(0, -1)},"sets":{\n${lines.join(',\n')}\n}}\n`;
}
