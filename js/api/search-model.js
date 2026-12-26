// =============================================================================
// api/search-model.js — finding a card by name, number and set, in any order. DOM-free.
//
// The cards come from data/search/{code}.json (tools/lib/search-index.mjs), rebuilt weekly. A search is
// split into words, and every word must fit the card somewhere: its name, its number, or the
// set it is in. Nobody has to say which is which, so "151" is a set and a number, and for
// Mew both. How well each word fits gives the order; then newest set first.
//
// WHICH LIST. Sets shows each language's own cards (ownList). Master sets and My binder show
// the European languages on the English card list (ui/mirror-model.js), so there a German card is an
// English card with its German name (mirrorList), if it was printed in German. Japanese, Chinese, Korean,
// Thai and Indonesian cards are lists of their own in both.
// =============================================================================

import { naturalCompare } from './catalog-model.js';
import { jpCardId, jpNumKey } from './jp-model.js';
import { readDexIds } from './match-model.js';
import { numberKey } from './overrides-model.js';
import { WESTERN, printedIn } from './printed-model.js';
import { foldName } from './species-model.js';

export { WESTERN };

// ── TEXT ──────────────────────────────────────────────────────────────────────

/** " mr mime ": folded words between spaces, so that a whole word and a first part are findable. */
export const wordsOf = s =>
  ` ${foldName(s)
    .replace(/['’`.]/g, '')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .join(' ')} `;
const squash = s => s.replaceAll(' ', '');

/** A number or set id for comparing: "TG05" and "tg5" are one, and so are "sv03.5" and "SV3.5". */
export const plainCode = s =>
  foldName(s)
    .replace(/\d+/g, d => String(Number(d)))
    .replace(/[^a-z0-9]/g, '');

// Chinese, Japanese, Korean and Thai are written without spaces between words.
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

const nameTexts = names => [...new Set(names.filter(Boolean).map(wordsOf))];

// ── THE LISTS ─────────────────────────────────────────────────────────────────

/** A search file → {sets: Map(set id → rows), copied}, or null when it is not one. */
export function readSearchFile(json) {
  if (!json?.builtAt || !json.sets || typeof json.sets !== 'object') return null;
  const good = r => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string';
  const sets = new Map(Object.entries(json.sets).flatMap(([id, rows]) => (Array.isArray(rows) ? [[id, rows.filter(good)]] : [])));
  return { sets, copied: json.copied || {} };
}

/** The file with the cards data/overrides.json adds in this language, as every page shows them. */
export function withOverrides(file, overrides, lang) {
  const sets = new Map(file.sets);
  for (const o of overrides || []) {
    if (o.lang !== lang) continue;
    const rows = sets.get(o.set) || [];
    if (rows.some(r => numberKey(lang, r[0]) === numberKey(lang, o.number))) continue;
    sets.set(o.set, [...rows, [o.number, o.name, ...(o.dexId ? [o.dexId] : []), ...(lang === 'ja' ? [] : [0])]]);
  }
  return { ...file, sets };
}

function setInfo({ id, name, names = [], code = null, count = null, date, symbol = null, ...more }) {
  const codes = [id, code].filter(Boolean).map(plainCode);
  return {
    id,
    name: name || id,
    codes,
    count,
    date: String(date || '').replaceAll('/', '-'),
    symbol,
    texts: nameTexts([name, ...names]),
    ...more,
  };
}

/** A set of data/sets.json, as it is called in `code`. */
function metaSet(meta, id, code) {
  const own = meta.lang?.[code] || {};
  return setInfo({
    id,
    name: meta.names?.[code]?.[id] || meta.names?.en?.[id],
    names: [meta.names?.en?.[id]],
    count: own.counts?.[id] || meta.counts?.[id],
    date: own.dates?.[id] || meta.dates?.[id],
    symbol: meta.symbols?.[id],
    serie: meta.setSeries?.[id] || null,
  });
}

const namesIn = file => new Map([...(file?.sets || [])].flatMap(([set, rows]) => rows.map(r => [`${set}-${r[0]}`, r[1]])));
const scanOf = row => !row.slice(2).includes(0);
const dexOf = row => readDexIds(row.slice(2).find(Array.isArray));

/**
 * A language's own cards, for Sets.
 * @param {object} file readSearchFile's
 * @param {object} lang a LANGUAGES entry
 * @param {object} [english] the English file, so that "Charizard" finds Glurak
 * @param {Map<string, number>} [dexByName] every Pokémon's number, so that "Nuzleaf" finds a
 *   card in a language with no list of names (Thai)
 */
export function ownList(file, lang, meta, english = null, dexByName = null) {
  const en = lang.code !== 'en' && WESTERN.includes(lang.code) ? namesIn(english) : new Map();
  const pokemon = new Map([...(dexByName || [])].map(([name, dex]) => [dex, name]));
  return [...file.sets].flatMap(([id, rows]) => {
    const set = metaSet(meta, id, lang.code);
    return rows.map(r => ({
      id: `${id}-${r[0]}`,
      set,
      num: r[0],
      name: r[1],
      texts: nameTexts([r[1], en.get(`${id}-${r[0]}`), ...dexOf(r).map(d => pokemon.get(d))]),
      code: plainCode(r[0]),
      langs: [lang.badge],
      dex: dexOf(r),
      scan: scanOf(r),
      via: file.copied[id] || null,
    }));
  });
}

/**
 * The English cards, each standing for its card in the languages asked for that it was
 * printed in: Master sets and My binder.
 * @param {object[]} langs LANGUAGES entries
 * @param {Map<string, object>} files code → the language's own file, for its names
 */
export function mirrorList(english, langs, files, meta) {
  const local = langs.filter(l => l.code !== 'en' && files.get(l.code)).map(l => [l.badge, namesIn(files.get(l.code))]);
  return [...english.sets].flatMap(([id, rows]) => {
    const set = metaSet(meta, id, 'en');
    set.texts = [...new Set([...set.texts, ...nameTexts(langs.map(l => meta.names?.[l.code]?.[id]))])];
    return rows.flatMap(r => {
      const printed = langs.filter(l => printedIn(l.code, id, r[0], meta.names));
      if (!printed.length) return [];
      const card = `${id}-${r[0]}`;
      const names = Object.fromEntries(local.map(([badge, map]) => [badge, map.get(card)]).filter(([, n]) => n));
      return {
        id: card,
        set,
        num: r[0],
        name: r[1],
        names,
        texts: nameTexts([r[1], ...Object.values(names)]),
        code: plainCode(r[0]),
        langs: printed.map(l => l.badge),
        dex: dexOf(r),
        scan: scanOf(r),
      };
    });
  });
}

/** The Japanese cards. `id` is without "JP_". @param {object[]} jpSets jp-source.jpSetList's */
export function japaneseList(file, jpSets) {
  return jpSets.flatMap(({ key, name, code, date, sym, limitless }) => {
    const set = setInfo({ id: key, name, code, date, symbol: sym, limitless });
    return (file.sets.get(key) || []).map(r => {
      const numKey = typeof r[2] === 'string' ? r[2] : jpNumKey(r[0], r[1]);
      const [num, total = null] = r[0].split('/');
      const id = jpCardId(key, numKey).slice(3);
      return { id, set, num, total, name: r[1], texts: nameTexts([r[1]]), code: plainCode(num), langs: ['JP'], dex: dexOf(r), numKey };
    });
  });
}

// ── WHAT WAS TYPED ────────────────────────────────────────────────────────────

/**
 * "Charizard #199/165" → charizard; number 199, of 165.
 * @returns {Array<{word:string, code:string, numberOnly?:boolean, total?:string}>}
 */
export function parseQuery(query) {
  const terms = [];
  for (const part of String(query ?? '')
    .replace(/\s*\/\s*/g, '/')
    .split(/\s+/)) {
    const [left, right = ''] = part.split('/');
    if (/\d/.test(left) && plainCode(right)) {
      terms.push({ word: '', code: plainCode(left), numberOnly: true, total: plainCode(right) });
      continue;
    }
    // "sv03.5-199" is a set and a number; "Ho-Oh" stays one word.
    for (const bit of part.split(/\/|-(?=[a-z]{0,4}\d+$)/i)) {
      const word = squash(wordsOf(bit));
      if (word) terms.push({ word, code: plainCode(bit), ...(bit.startsWith('#') && { numberOnly: true }) });
    }
  }
  return terms;
}

const isNumber = s => /^\d+$/.test(s);

/** Is there enough to search for? One letter would be thousands of cards. */
export const enoughTyped = query => parseQuery(query).some(t => t.word.length > 1 || isNumber(t.code) || t.total || NO_SPACES.test(t.word));

/**
 * Other ways to write a word, for a list in another script: "pikachu" → 皮卡丘 in Chinese,
 * and ピカチュウ → pikachu for the Japanese cards, which are listed by their English names.
 * @param {Array<{name:string}>} catalog state.speciesCatalog
 * @param {object} native state.nativeNames
 * @returns {(badge:string, word:string) => string[]}
 */
export function speciesWords(catalog, native) {
  const find = (badge, word) => {
    const map = native?.[badge],
      typedNative = NO_SPACES.test(word);
    if (!map || typedNative !== (badge === 'JP') || (!typedNative && word.length < 3)) return [];
    return catalog.flatMap(({ name }) => {
      const own = squash(wordsOf(map[name]));
      if (!own) return [];
      if (typedNative) return own.includes(word) ? [squash(wordsOf(name))] : [];
      return NO_SPACES.test(own) && wordsOf(name).includes(` ${word}`) ? [own] : [];
    });
  };
  const known = new Map();
  return (badge, word) => {
    const at = `${badge} ${word}`;
    if (!known.has(at)) known.set(at, find(badge, word));
    return known.get(at);
  };
}

// ── HOW WELL A WORD FITS ── 0 is not at all ─────────────────────────────────────

function fitText(text, word) {
  if (text.length === word.length + 2 && text.includes(word)) return 6;
  if (text.includes(` ${word} `)) return 4;
  if (isNumber(word)) return 0; // "25" is not the start of "251"
  if (word.length > 1 && text.includes(` ${word}`)) return 3;
  return word.length >= (NO_SPACES.test(word) ? 1 : 3) && squash(text).includes(word) ? 2 : 0;
}

function fitSet(set, { word, code, numberOnly }) {
  if (numberOnly) return 0;
  if (code && set.codes.includes(code)) return 5;
  // "sv" is every Scarlet & Violet set; "sv1" is not "sv10".
  const starts = /^[a-z]{2,}$/.test(code) && set.codes.some(c => c.startsWith(code)) ? 2 : 0;
  return Math.max(starts, ...set.texts.map(t => Math.min(fitText(t, word), 5)));
}

function fitNumber(card, { code, total }) {
  if (!code) return 0;
  const digits = isNumber(code) && card.code.replace(/^[a-z]+/, '') === code; // 44 for SWSH044
  const fit = card.code === code ? 4 : digits ? 2 : 0;
  if (!fit || !total) return fit;
  const { official, total: all } = card.set.count || {};
  const sizes = card.total ? [plainCode(card.total)] : [official, all].filter(Boolean).map(String);
  return sizes.includes(total) || sizes.includes(total.replace(/^[a-z]+/, '')) ? fit + 2 : 0; // TG05/TG30
}

function fitName(card, { word, numberOnly }, aliases) {
  if (numberOnly) return 0;
  const best = Math.max(...card.texts.map(t => fitText(t, word)));
  if (best || !aliases) return best;
  const others = card.langs.flatMap(badge => aliases(badge, word));
  return others.length && card.texts.some(t => others.some(o => squash(t).includes(o))) ? 3 : 0;
}

/** A card's score, or 0 when one of the terms fits nowhere. */
function scoreOf(card, terms, setFits, aliases) {
  let score = 0,
    called = '';
  for (let i = 0; i < terms.length; i++) {
    const name = fitName(card, terms[i], aliases),
      number = fitNumber(card, terms[i]);
    const fits = [name, number, setFits[i]].filter(Boolean);
    if (!fits.length) return 0;
    // A number that fits twice says more: Mew is number 151 of the set 151.
    score += Math.max(...fits) + (number && setFits[i] ? 1 : 0);
    if (name && name === Math.max(...fits)) called += terms[i].word;
  }
  if (!called) return score;
  // "pikachu" is Pikachu before it is Pikachu ex.
  const names = card.texts.map(squash);
  return score + (names.includes(called) ? 3 : names.some(n => n.startsWith(called)) ? 1 : 0);
}

function run(list, terms, aliases) {
  const known = new Map(); // a set's fits, worked out once
  const fitsOf = set =>
    known.get(set) ||
    known
      .set(
        set,
        terms.map(t => fitSet(set, t)),
      )
      .get(set);
  return list.map(card => ({ card, score: scoreOf(card, terms, fitsOf(card.set), aliases) })).filter(f => f.score);
}

const newestFirst = (a, b) => (a.date === b.date ? naturalCompare(a.id, b.id) : a.date < b.date ? 1 : -1);

/**
 * The cards that fit, best first.
 * @param {object[]} list cards of one or more of the lists above
 * @param {string} query
 * @param {(badge:string, word:string) => string[]} [aliases] speciesWords'
 * @returns {{cards:object[], loose:string|null}} `loose`: no set of that size has the number,
 *   so the total after the slash was left out
 */
export function searchCards(list, query, aliases = null) {
  const terms = parseQuery(query);
  if (!terms.length) return { cards: [], loose: null };
  let found = run(list, terms, aliases),
    loose = null;
  const total = terms.find(t => t.total)?.total;
  if (!found.length && total) {
    found = run(
      list,
      terms.map(t => ({ ...t, total: undefined })),
      aliases,
    );
    if (found.length) loose = total;
  }
  found.sort((a, b) => b.score - a.score || newestFirst(a.card.set, b.card.set) || naturalCompare(a.card.num, b.card.num));
  return { cards: found.map(f => f.card), loose };
}
