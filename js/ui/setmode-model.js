// =============================================================================
// ui/setmode-model.js — single-set mode's countable half, DOM-free.
//
// Same split as grid-height.js / setnav-index.js / dashboard-model.js etc.
//
// parseCardId is IMPORTED from dashboard-model rather than re-derived: both modules
// read the same `${badge}_${setId}-${localId}` checklist ids, and a second copy of that
// rule is a second place for the JP special case to be got wrong.
// =============================================================================

import { logoFor, parseCardId, percentComplete } from './dashboard-model.js';
import { printTotals, printUnset } from './prints-model.js';
import { addedSet } from '../api/added-sets.js';
import { LANGUAGES, DIGITAL_SERIES, OTHER_SERIES_ID, OTHER_SERIES_NAME } from '../config.js';

/**
 * Does this checklist id belong to `setId`?
 *
 * state.ssChecked holds ids for EVERY set ever ticked, not just the open one, so every
 * consumer — progress, select-all, clear, print — has to filter. One predicate rather
 * than four copies of the same slice-and-compare.
 *
 * @param {string|null} [badge] only this language's tick of the card
 */
export function belongsToSet(id, setId, badge = null) {
  const card = parseCardId(id);
  return !!setId && card.setId === setId && (!badge || card.badge === badge);
}

/**
 * How many cards a set has, or null when no source says. `total` counts every card, secret
 * rares and subsets included; `official` is only the number printed on the cards ("/165").
 * @param {{official?:number, total?:number}|null} count data/sets.json, or TCGdex's own
 * @param {number} [extra] cards data/overrides.json adds to the set, which no count includes
 */
export function setSize(count, extra = 0) {
  const n = Math.max(count?.total || 0, count?.official || 0);
  return n > 0 ? n + extra : null;
}

/**
 * The part of a set that TCGdex lists as a set of its own, though its cards come out of the
 * same packs. Written down, because nothing in the data says which belong together. A set
 * counts its gallery along when you ask for it (state.ssGalleries); the ticks do not change.
 */
const GALLERIES = {
  swsh9: ['swsh9tg', 'Trainer Gallery'],
  swsh10: ['swsh10tg', 'Trainer Gallery'],
  swsh11: ['swsh11tg', 'Trainer Gallery'],
  swsh12: ['swsh12tg', 'Trainer Gallery'],
  'swsh12.5': ['swsh12.5gg', 'Galarian Gallery'],
  'swsh4.5': ['swsh4.5sv', 'Shiny Vault'],
  sm115: ['sma', 'Shiny Vault'],
  cel25: ['cel25cc', 'Classic Collection'],
  '30th': ['30th-c', 'Classic Collection'],
};
const MAIN_OF = new Map(Object.entries(GALLERIES).map(([main, [id]]) => [id, main]));

/** The gallery a set has, joined to it or not. @returns {{id:string, label:string}|null} */
export function galleryOf(setId) {
  const [id, label] = (Object.hasOwn(GALLERIES, setId ?? '') && GALLERIES[setId]) || [];
  return id ? { id, label } : null;
}

/** The gallery that counts along with a set. @param {Set<string>} joined state.ssGalleries */
const joinedGallery = (setId, joined) => (joined.has(setId) ? galleryOf(setId) : null);

/** Where a set is shown: a gallery that is joined to its set has no page of its own. */
export const shownSet = (setId, joined) => (joined.has(MAIN_OF.get(setId)) ? MAIN_OF.get(setId) : setId);

/** Several setTally's as one. A size that is not known makes the whole unknown. */
export function sumTallies(tallies) {
  const cards = tallies.reduce((n, t) => n + t.cards, 0);
  const total = tallies.some(t => t.total === null) ? null : tallies.reduce((n, t) => n + t.total, 0);
  return { cards, total, pct: percentComplete(cards, total) };
}

const localIdOf = id => id.slice(id.lastIndexOf('-') + 1);

/**
 * How far a set is, in one language: every card counts, secret cards too.
 *
 * Once the card list is loaded the total is never below it, so a count that is missing or
 * out of date cannot make a set read complete. A ticked card the list does not have (the
 * source dropped or renumbered it) adds to the total, or it would hide a missing one.
 *
 * @param {Iterable<string>} ids state.ssChecked
 * @param {number|null} size setSize
 * @param {string[]|null} [listed] the local ids of the set's card list, once it is loaded
 * @returns {{cards:number, total:number|null, pct:number|null}} null: not known
 */
export function setTally(ids, setId, badge, size, listed = null) {
  const have = new Set();
  for (const id of ids) if (belongsToSet(id, setId, badge)) have.add(localIdOf(id));
  const total = listed?.length ? Math.max(size || 0, new Set([...listed, ...have]).size) : size;
  return { cards: have.size, total, pct: percentComplete(have.size, total) };
}

/**
 * The same tally in versions, as Stacked and Split count (prints-model.printTotals). What of it is
 * not in the list, such as a card TCGdex counts but does not list yet, stays one each.
 * @param {{cards:number, total:number|null}} tally setTally
 * @param {{id:string, keys:string[]}[]} listed the set's cards, with their print keys
 * @param {{cards:Set<string>, prints:Set<string>}} ticks
 * @returns {{have:number, total:number|null, unnamed:number}} `unnamed`: owned without a version
 */
export function versionTally(tally, listed, { cards, prints }) {
  let have = tally.cards,
    total = tally.total,
    unnamed = 0;
  for (const { id, keys } of listed) {
    const [all, done] = printTotals(cards, prints, id, keys);
    if (total !== null) total += all - 1;
    have += done - (cards.has(id) ? 1 : 0);
    if (printUnset(cards, prints, id, keys)) unnamed++;
  }
  return { have, total, unnamed };
}

/** One set in one language, as a Map key. */
export const listKey = (lang, setId) => `${lang} ${setId}`;

/** listKey → how many cards data/overrides.json adds to that set. A set we added ourselves already counts them. */
export function extraCards(overrides) {
  const out = new Map();
  for (const o of overrides) if (!addedSet(o.set)) out.set(listKey(o.lang, o.set), (out.get(listKey(o.lang, o.set)) || 0) + 1);
  return out;
}

/** One set in one language, for Home. `left` and `pct` are null when its size is not known. */
export function setRow(meta, extra, setId, lang, owned = 0, joined = new Set()) {
  const gallery = joinedGallery(setId, joined);
  const sizes = [setId, ...(gallery ? [gallery.id] : [])].map(id => setSize(countFor(meta, lang, id), extra.get(listKey(lang, id))));
  const total = sizes.includes(null) ? null : sizes.reduce((a, b) => a + b);
  return {
    id: setId,
    lang,
    name: setDisplayName(meta, setId, lang) || setId,
    ...(gallery && { plus: gallery.label }),
    date: dateFor(meta, lang, setId),
    symbol: meta?.symbols?.[setId] || null,
    logo: logoFor(meta, setId, lang),
    owned,
    total,
    left: total === null ? null : Math.max(0, total - owned),
    pct: percentComplete(owned, total),
  };
}

/**
 * Every set with a tick in the Sets checklist, one row per language, closest to complete
 * first; complete ones after those, and sets of unknown size last.
 * @param {Iterable<string>} ids state.ssChecked
 * @param {object} meta data/sets.json
 * @param {Map<string, number>} [extra] extraCards
 * @param {Set<string>} [joined] state.ssGalleries
 * @returns {Array<object>} setRow's
 */
export function startedSets(ids, meta = {}, extra = new Map(), joined = new Set()) {
  const have = new Map(); // `${badge}_${setId}` → ids
  for (const id of ids) {
    const { badge, setId: own } = parseCardId(id);
    if (!own) continue;
    const setId = shownSet(own, joined);
    const k = `${badge}_${setId}`;
    if (!have.has(k)) have.set(k, { badge, setId, cards: new Set() });
    have.get(k).cards.add(id);
  }
  const rank = r => (r.left === null ? 2 : r.left === 0 ? 1 : 0);
  return [...have.values()]
    .map(({ badge, setId, cards }) => setRow(meta, extra, setId, LANGUAGES.find(l => l.badge === badge)?.code || 'en', cards.size, joined))
    .sort((a, b) => rank(a) - rank(b) || a.left - b.left || b.owned - a.owned || (a.name < b.name ? -1 : 1));
}

/** A set's name for people: in the language it is browsed in, then English, then any; or null. */
export function setDisplayName(meta, setId, lang = 'en') {
  const names = meta?.names || {};
  return names[lang]?.[setId] || names.en?.[setId] || Object.values(names).find(n => n?.[setId])?.[setId] || null;
}

/**
 * The picker's rows, from data/sets.json's four maps.
 *
 * Newest first. Sets with no release date sort LAST rather than to 1970 — the same rule
 * the dashboard uses, and for the same reason: a missing date is unknown, not ancient.
 *
 * @param {object} meta data/sets.json
 * @param {object} [opts]
 * @param {string} [opts.lang] LANGUAGES `code`. Only sets that exist in this language
 *   are returned, named in it.
 * @param {boolean} [opts.includeDigital] include TCG Pocket. Off: the picker is a tool
 *   for completing a PHYSICAL set.
 * @param {Set<string>} [opts.joined] state.ssGalleries: those sets get their `gallery`, which
 *   leaves the list itself
 * @param {object} [opts.copied] language code → ids of the sets with a copied card list
 *   (router.copiedSets)
 */
export function buildSetList(meta = {}, { lang = 'en', includeDigital = false, copied = {}, joined = new Set() } = {}) {
  const noCards = new Set(meta.lang?.[lang]?.noCards || []);
  const copies = new Set(copied[lang] || []);
  const names = meta.names?.[lang] || {};
  const setSeries = meta.setSeries || {};
  const rows = [];
  for (const id of Object.keys(names)) {
    if (!includeDigital && isDigitalOnly(id, setSeries)) continue;
    if (names[shownSet(id, joined)] && shownSet(id, joined) !== id) continue;
    const gallery = joinedGallery(id, joined);
    rows.push({
      id,
      name: names[id] || id,
      date: dateFor(meta, lang, id),
      symbol: meta.symbols?.[id] || null,
      logo: logoFor(meta, id, lang),
      count: countFor(meta, lang, id),
      serie: setSeries[id] || OTHER_SERIES_ID,
      // TCGdex lists the set but has no card list for it in this language — 80 of
      // Italian's 190, 43 of Thai's 72. The picker renders these inert; clicking one
      // would otherwise land on "no cards" with no way to have known. A set whose list we
      // copied from another language (data/cat/{lang}/copied.json) opens like any other.
      empty: noCards.has(id) && !copies.has(id),
      ...(gallery && names[gallery.id] && { gallery: { ...gallery, count: countFor(meta, lang, gallery.id) } }),
      ...(noCards.has(id) && copies.has(id) && { copied: true }),
    });
  }
  return sortSetRows(rows);
}

const VIA_LABEL = { en: 'English', ja: 'Japanese' };

/**
 * What Set mode says about a copied card list: a sentence above the grid and a shorter one
 * on each tile. null for a set with its own list.
 * @param {Array<{via?:string}>} cards the open set's cards
 * @param {string} label the set's language ("Italian")
 * @param {string} [what] whose list it is
 */
export function copiedNote(cards, label, what = 'this set') {
  const via = (cards || []).find(c => c.via)?.via;
  if (!via) return null;
  const from = VIA_LABEL[via] || via;
  return {
    set:
      `TCGdex has no ${label} card list for ${what} yet, so this one is copied from the ${from} set. ` +
      (via === 'ja' ? 'It covers the main numbered cards only, without secret rares. ' : '') +
      `Names that could not be translated are in ${from}. Your ticks stay when the real list arrives.`,
    card: `Copied from the ${from} set's list; not confirmed in ${label}`,
  };
}

/**
 * Sort rows by release date. Undated sorts LAST in BOTH directions — a missing date is
 * unknown, not ancient, so flipping the order must not promote it to the top.
 */
export function sortSetRows(rows, { asc = false } = {}) {
  const dir = asc ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (!a.date && !b.date) return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return (b.date < a.date ? -1 : b.date > a.date ? 1 : 0) * dir;
  });
}

/** Is this set a digital-only product (Pokémon TCG Pocket)? */
export function isDigitalOnly(setId, setSeries = {}) {
  return DIGITAL_SERIES.has(setSeries[setId]);
}

// data/sets.json keeps dates/counts as FLAT maps holding the union across languages,
// with per-language values recorded in `lang` ONLY where they differ. These two resolve
// that: override, then flat, then null. Never 0 or '' — an absent count and a count of
// zero render differently and mean different things.
export const dateFor = (meta, lang, id) => meta?.lang?.[lang]?.dates?.[id] ?? meta?.dates?.[id] ?? null;
export const countFor = (meta, lang, id) => meta?.lang?.[lang]?.counts?.[id] ?? meta?.counts?.[id] ?? null;

/**
 * Which languages the picker's selector should offer, with each one's set count.
 *
 * Derived from what the snapshot actually holds rather than from LANGUAGES, because
 * coverage is wildly uneven — 218 English sets against 70 Indonesian — and offering a
 * language with nothing behind it is a dead option.
 */
export function pickerLanguages(meta = {}, { includeDigital = false } = {}) {
  const setSeries = meta.setSeries || {};
  const out = [];
  for (const l of LANGUAGES) {
    const map = meta.names?.[l.code];
    if (!map) continue;
    const count = Object.keys(map).filter(id => includeDigital || !isDigitalOnly(id, setSeries)).length;
    if (!count) continue;
    out.push({ code: l.code, label: l.label, badge: l.badge, count });
  }
  return out;
}

/**
 * Group rows by TCGdex series, newest series first.
 *
 * `asc` flips BOTH levels — the group order and the rows inside each group — because a
 * half-reversed list reads as a bug. Series absent from `seriesList` (and the 'other'
 * bucket) sort last: they are the ones with no release date to place them by.
 *
 * @param {Array} rows        buildSetList output
 * @param {Array} seriesList  meta.series[lang] — [{id,name,date}], already newest-first
 */
export function groupSetsBySeries(rows, seriesList = [], { asc = false } = {}) {
  const meta = new Map(seriesList.map((s, i) => [s.id, { ...s, order: i }]));
  const groups = new Map();
  for (const row of rows) {
    const id = row.serie || OTHER_SERIES_ID;
    if (!groups.has(id)) {
      const m = meta.get(id);
      groups.set(id, {
        id,
        name: m?.name || (id === OTHER_SERIES_ID ? OTHER_SERIES_NAME : id),
        date: m?.date || null,
        order: m?.order ?? Number.MAX_SAFE_INTEGER,
        rows: [],
      });
    }
    groups.get(id).rows.push(row);
  }
  const out = [...groups.values()];
  out.sort((a, b) => {
    if (a.date && b.date) {
      const cmp = b.date < a.date ? -1 : b.date > a.date ? 1 : 0;
      return asc ? -cmp : cmp;
    }
    // Undated last in both directions, for the same reason sortSetRows does it.
    if (a.date) return -1;
    if (b.date) return 1;
    return a.order - b.order;
  });
  for (const g of out) g.rows = sortSetRows(g.rows, { asc });
  return out;
}

/**
 * Does a picker row match the search box?
 *
 * Matches on NAME and on SET ID. The id matters more than it looks: people who know the
 * hobby search "sv05" or "base1" far more precisely than they can spell "Temporal
 * Forces", and it is what the app shows in the URL-ish places anyway.
 */
export function matchesSetQuery(row, query) {
  const q = String(query || '')
    .trim()
    .toLowerCase();
  if (!q) return true;
  return [row.name, row.id, row.gallery?.label, row.gallery?.id].some(text =>
    String(text || '')
      .toLowerCase()
      .includes(q),
  );
}
