// =============================================================================
// tools/lib/copied.mjs — card lists for the sets TCGdex names in a language without
// listing a card (docs/data-source-plan.md, Phase 2). Pure: tools/build-catalog.mjs
// fetches and writes.
//
// The cards are in TCGdex under another language, with the same set id and numbers:
//   · German, French, Spanish, Italian and Portuguese sets are the English set. The whole
//     list is copied.
//   · Korean, Thai and Indonesian sets are the Japanese set. Only the main run (1 to the
//     printed size) is copied: these languages list fewer secret rares, so the rest of
//     the Japanese list would be a guess.
// In every set that has both lists, every number is spelled the same (74,000 cards,
// 2026-12-22), so a copied card has the id it keeps when TCGdex adds the real list, and
// no tick is lost.
//
// Left out: promo sets (nothing shows their contents match across languages), the sets
// TCGdex files elsewhere (gaps.mjs, FILED_ELSEWHERE) and TCG Pocket.
//
// Copies are written to a file of their own, data/cat/{lang}/copied.json, not into the
// letter shards: opening a copied set costs one file, and a tool that reads the shards for
// what TCGdex lists (the pruning of overrides, the Missing card check) never sees a copy.
//
// A copied row is [set, number, name, category, 0, via]: the 0 because TCGdex has no scan
// in that language, `via` the list it came from (js/api/catalog-model.js, rowVia). Pokédex
// numbers stay behind, because only the English list is matched by them.
// =============================================================================

import { DIGITAL_SERIES } from '../../js/config.js';
import { naturalCompare, rowDexIds } from '../../js/api/catalog-model.js';
import { runNumber } from './coverage.mjs';
import { FILED_ELSEWHERE } from './gaps.mjs';

/** App language → the list its empty sets are copied from. */
export const COPY_FROM = Object.freeze({ de: 'en', fr: 'en', es: 'en', it: 'en', pt: 'en', ko: 'ja', th: 'ja', id: 'ja' });

// "Wizards Black Star Promos", "Kartu Promo", "S-P".
const isPromo = (id, names) => /-P$/.test(id) || names.some(n => /promo|プロモ/i.test(n || ''));

// ── Names ─────────────────────────────────────────────────────────────────────

// What may follow a Pokémon's name and is printed the same in every language. Any other
// name ("Dark Charizard", "キョウのビードル") has words of its own to translate and is kept
// as the source prints it: half a translation would be a name no card has.
const SUFFIX = /^[ -]?(ex|EX|GX|VMAX|VSTAR|V)$/;
// How it joins a translated name: "Arkani-ex" and "Acquecrespe-ex", but "Amfira GX" and
// "카디나르마 ex". Scored against every card both lists have (2026-12-22): all the names this
// gives match in es, it, pt and ko, and all but one in id.
const joiner = (code, suffix) => ((code === 'de' || code === 'it') && /^ex$/i.test(suffix) ? '-' : ' ');

/**
 * A function giving a source row's name in `code`, when the card is named after a Pokémon
 * whose name in that language is known; else the source's own name.
 * @param {object} species data/species.json
 * @param {string} code LANGUAGES code of the language copied into
 * @param {string} badge its badge, the key of species.json's native columns
 */
export function nameIn(species, code, badge) {
  const rows = species?.species || [];
  const native = species?.native?.[badge] || [];
  const via = COPY_FROM[code];
  // Indonesian cards print the English names. A name species.json leaves out of a European
  // column is the same as the English one. A Thai name is not known at all.
  const target = i => native[i] || (via === 'en' || code === 'id' ? rows[i][2] : null);
  const at = new Map();
  rows.forEach((s, i) => at.set(via === 'en' ? s[0] : species.native?.JP?.[i], i));
  const swap = (name, from, i) => {
    const to = target(i);
    if (!from || !to || !name.startsWith(from)) return null;
    const rest = name.slice(from.length);
    const suffix = rest.match(SUFFIX)?.[1];
    if (rest && !suffix) return null;
    // A name that is the same in both languages stays exactly as the source prints it.
    return !rest || to === from ? to + rest : to + joiner(code, suffix) + suffix;
  };
  if (via === 'en') {
    return row => {
      for (const dex of rowDexIds(row)) {
        const i = at.get(dex);
        const got = i === undefined ? null : swap(row[2], rows[i][2], i);
        if (got) return got;
      }
      return row[2];
    };
  }
  return row => {
    const base = row[2].replace(/[ -]?(?:ex|EX|GX|VMAX|VSTAR|V)$/, '');
    const i = at.get(base);
    return (i === undefined ? null : swap(row[2], base, i)) || row[2];
  };
}

// ── The copy ──────────────────────────────────────────────────────────────────

/** Rows → set id → its rows, each card once (a row is filed under several shards). */
export function rowsBySet(rows) {
  const seen = new Set(),
    out = new Map();
  for (const r of rows || []) {
    const id = `${r[0]}-${r[1]}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (!out.has(r[0])) out.set(r[0], []);
    out.get(r[0]).push(r);
  }
  return out;
}

/**
 * The rows to copy into `code`: one set of cards per set it names and lists no card of.
 * @param {string} code LANGUAGES code
 * @param {Iterable<string>} ownSets the sets the language's own list has cards of
 * @param {Array[]} sourceRows catalogue rows of the language COPY_FROM names
 * @param {object} sets data/sets.json
 * @param {(row:Array)=>string} [rename] nameIn()'s answer
 * @returns {{rows:Array[], sets:string[], without:string[]}} `without`: the empty sets the
 *   source cannot fill (promos and sets filed elsewhere are in neither list)
 */
export function copiedRows(code, ownSets, sourceRows, sets, rename = row => row[2]) {
  const via = COPY_FROM[code];
  if (!via) return { rows: [], sets: [], without: [] };
  const own = new Set(ownSets);
  const source = rowsBySet(sourceRows);
  const rows = [],
    filled = [],
    without = [];
  for (const [id, name] of Object.entries(sets?.names?.[code] || {})) {
    if (own.has(id) || FILED_ELSEWHERE[id] || DIGITAL_SERIES.has(sets.setSeries?.[id])) continue;
    if (isPromo(id, [name, sets.names.en?.[id]])) continue;
    const size = Number(sets.lang?.[code]?.counts?.[id]?.official ?? sets.counts?.[id]?.official) || 0;
    const cards = (source.get(id) || []).filter(r => {
      if (via === 'en') return true;
      const n = runNumber(r[1]);
      return n !== null && n >= 1 && n <= size;
    });
    if (!cards.length) {
      without.push(id);
      continue;
    }
    filled.push(id);
    for (const r of cards) rows.push([id, r[1], rename(r), r[3] || null, 0, via]);
  }
  rows.sort((a, b) => naturalCompare(a[0], b[0]) || naturalCompare(a[1], b[1]));
  return { rows, sets: filled.sort(naturalCompare), without: without.sort(naturalCompare) };
}
