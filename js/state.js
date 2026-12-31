// =============================================================================
// state.js — ALL mutable application state in one place, plus its persistence.
//
// DESIGN: state lives on a single exported `state` OBJECT (not as separate
// `export let` bindings). ES modules export read-only live bindings, so a
// consumer module cannot do `activeLangs = new Set(...)` on an imported binding;
// on an object every module can write `state.activeLangs = …` and all of them see
// it. tools/state-prefix-scan.mjs fails the build on a bare state name.
//
// All reads/writes to localStorage go through storage.js (quota-safe).
// =============================================================================

import * as storage from './storage.js';
import {
  CACHESTORE,
  SORTSTORE,
  MODESTORE,
  TMSSTORE,
  TMSOWNEDSTORE,
  BINDERSORTSTORE,
  BINDER_ORDERS,
  LISTVIEWSTORE,
  MSETORDERSTORE,
  TMSFILTERSTORE,
  TMSCACHESTORE,
  SETTARGETSTORE,
  SETCHKSTORE,
  SETGALLERYSTORE,
  SETPICKERSTORE,
  SETCHKPRINTSTORE,
  PRINTVIEWSTORE,
  STANDINSTORE,
  POKENAMESTORE,
  CARDGLOWSTORE,
  PRICECURSTORE,
  PRICEKINDSTORE,
  PRICE_KINDS,
  LASTPLACESTORE,
  ALSOINSTORE,
  BADGE_ORDER,
  DEFAULT_POKEMON,
  DEFAULT_MODE,
  DEFAULT_PRINT_VIEW,
  isValidPrintView,
  DEFAULT_PRICE_CUR,
  isValidPriceCur,
  POKEMON_CATALOG,
  NATIVE_NAMES,
} from './config.js';
import { NAME_LANGS } from './api/species-model.js';
import { gapsOf, looksUnread } from './api/versions-model.js';
import { readAlsoIn } from './ui/also-in-model.js';
import { prunePrints } from './ui/prints-model.js';
import { lastResort, readPlaces, tickedIn } from './ui/home-model.js';
import { listKey, readMset } from './ui/mset-model.js';
import { MAIN, freeId, idOfDefinition, keysOfMset, msetExists, msetIds, readStored, tickKeys, writeStored } from './msets.js';
import {
  binderExists,
  binderIds,
  binderListKeys,
  freeBinderId,
  idOfBinder,
  keysOfBinder,
  readBinder,
  storedBinder,
  writeBinder,
} from './binders.js';
import { mergeTicks } from './ticks-model.js';

// Persisted blobs are read back defensively. `new Set(nonIterable)` throws, and
// this module runs at import time — so one corrupt localStorage value (a manual
// edit, a half-written quota failure, a schema change) used to throw before any
// UI existed, leaving a blank page with no way to recover short of clearing site
// data by hand. Fall back to the default instead.
function persistedArray(key, fallback) {
  const v = storage.getJSON(key, null);
  return Array.isArray(v) ? v : fallback;
}

/** Tick lists whose saved text could not be read; main.js tells the user. */
export const damagedLists = new Set();

/** A saved tick list, or null when there is none. Unreadable text is kept as `<key>_bad`. */
function storedTicks(key) {
  const raw = storage.get(key);
  if (raw === null) return null;
  const list = storage.getJSON(key, null);
  if (Array.isArray(list)) return list;
  if (!damagedLists.has(key)) storage.set(`${key}_bad`, raw); // the next tick writes over the original
  damagedLists.add(key);
  return null;
}

const tmsFilter = persistedArray(TMSFILTERSTORE, BADGE_ORDER);
// {lang, asc}. Same defensive read as persistedArray: a corrupt value here would throw
// at import time, before any UI exists to report it.
const pickerPrefs = (() => {
  const v = storage.getJSON(SETPICKERSTORE, null);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
})();

// The order was one choice for all Master sets once. A set without an order of its own keeps it.
const OLD_ORDER = storage.get(MSETORDERSTORE) === 'picture' ? 'look' : storage.get(SORTSTORE) === 'asc' ? 'old' : 'new';

// ── THE STATE OBJECT ──────────────────────────────────────────────────────────
export const state = {
  // — Master sets, persisted —
  // What stands here is ONE of them, the current one: `msId`, the set that is open or was
  // last. openMset() below puts another in its place. The sets themselves: msets.js.
  msId: MAIN,
  msOpen: false, // the Master sets page shows this set; false = the page with all of them (runtime)
  msName: '', // '' = called after what is in it (ui/mset-model.js)
  msParts: [], // [kind, value][]: illustrators, rarities, words (api/themes-model.js)
  msCameos: false, // with the cards its Pokémon are in the picture of
  pokemonList: [...DEFAULT_POKEMON],
  // English only on a new set. The grid renders one tile PER LANGUAGE per card
  // (12 badges), so an all-on default buried the cards most people actually want under
  // eleven other printings. Extra languages are added from the language picker.
  activeLangs: new Set(['EN']), // MS language filter
  checked: new Set(), // Set<cardId>: the very list of msetTicks(msId), never replaced
  msOrder: 'new', // ui/mset-model.js ORDERS
  // Boot ALWAYS lands on the dashboard — a product decision, not a fallback. MODESTORE
  // is still written on every switch, because the mode is part of the shareable session
  // (io.js encodeSession) and of the export envelope; it is simply not read back as a
  // landing preference. A "#s=" link's mode DOES win: applySession runs after this
  // module is initialised and before the first render.
  appMode: DEFAULT_MODE,

  // — My binders, persisted —
  // As with Master sets, what stands here is ONE of them, the current one: `bdId`. The four
  // lists are the very Sets of binderTicks(bdId), never replaced. The binders: binders.js.
  bdId: MAIN,
  bdOpen: false, // the page shows this binder; false = the page with all of them (runtime)
  tmsIncluded: new Set(), // Set<cardId>, the cards CHOSEN for it
  tmsOwned: new Set(), // Set<cardId>, those you have (ui/binder-model.js)
  tmsSort: (v => (BINDER_ORDERS.includes(v) ? v : 'poke'))(storage.get(BINDERSORTSTORE)), // the order of a binder's cards
  tmsActiveLangs: new Set(tmsFilter), // TMS sticky lang filter
  tmsPokeCache: new Map(), // pokeName → card[] (restored below)
  tmsCacheTimes: new Map(), // pokeName → when that list was read; 0 or absent = read it again
  tmsNoVersions: new Set(), // the names whose list lacks versions, as TCGdex did not answer: read it again

  // — Single set, persisted —
  // NAMING: every key on this object becomes a reserved bare identifier across js/**
  // (tools/state-prefix-scan.mjs fails the build on one), so these carry the same kind
  // of mode prefix as tms*. `setTarget`/`setChecked` were the obvious names and are
  // exactly the ones a future `function setChecked(...)` would collide with.
  ssTarget: storage.get(SETTARGETSTORE) || null, // chosen set id
  ssChecked: new Set(storedTicks(SETCHKSTORE)), // Set<cardId>, SEPARATE from `checked`
  // NO ssActiveLangs. Single-set mode has no language filter: the language is chosen in
  // the picker, before the set, so the open set has exactly one. ssPickerLang below is
  // that choice.
  ssCardCounts: {}, // setId → {official,total}, from data/sets.json (runtime)
  // Picker chrome. Device-local, like SETNAVSTORE and for the same reason — a link
  // shared from a desktop should not reorder the recipient's list.
  ssGalleries: new Set(persistedArray(SETGALLERYSTORE, [])), // set ids whose gallery counts along (setmode-model GALLERIES)
  ssPickerLang: pickerPrefs.lang || 'en',
  ssPickerAsc: !!pickerPrefs.asc, // false = newest first

  // — Per-print tracking, persisted (see js/ui/prints-model.js) —
  // One print set per card checklist, ids `${cardId}#${printKey}`. Filled below, once the
  // card sets exist, because a print whose card is not ticked is dropped on the way in.
  msPrints: new Set(), // Set<printId>, Master set     (beside `checked`, and like it)
  ssPrints: new Set(), // Set<printId>, Single set     (beside `ssChecked`)
  tmsPrints: new Set(), // Set<printId>, binder, chosen (beside `tmsIncluded`)
  tmsOwnedPrints: new Set(), // Set<printId>, binder, owned (beside `tmsOwned`)
  // 'off' | 'chips' | 'tiles'. A shareable setting, like the language filters.
  standInArt: storage.get(STANDINSTORE) !== 'off', // show another language's scan when there is none
  pokeNames: (v => (NAME_LANGS.includes(v) ? v : 'EN'))(storage.get(POKENAMESTORE)), // the language of the Pokémon search
  cardGlow: storage.get(CARDGLOWSTORE) === 'card', // the large card's own colours behind it (ui/preview.js)
  priceCur: (v => (isValidPriceCur(v) ? v : DEFAULT_PRICE_CUR))(storage.get(PRICECURSTORE)), // 'eur' | 'usd' | 'off'
  priceKind: (v => (PRICE_KINDS.includes(v) ? v : PRICE_KINDS[0]))(storage.get(PRICEKINDSTORE)),
  showAlsoIn: readAlsoIn(storage.get(ALSOINSTORE)), // true | false | null = nobody has answered (ui/also-in.js)
  printView: (v => (isValidPrintView(v) ? v : DEFAULT_PRINT_VIEW))(storage.get(PRINTVIEWSTORE)),

  listView: storage.get(LISTVIEWSTORE) === 'list', // cards on lines, not in a grid

  // Where cards were ticked last, newest first, for Home's Continue (ui/home-model.js).
  // Read once: a tick in another tab is not this tab's last one.
  lastPlaces: readPlaces(storage.getJSON(LASTPLACESTORE, null)),

  // — Pokémon catalogue, runtime only —
  // The built-in lists until boot loads data/species.json (main.js), which replaces them
  // with the full National Dex; they stay if the file is missing (api/species-model.js).
  speciesCatalog: POKEMON_CATALOG, // [{name, dex, gen}], dex order
  nativeNames: NATIVE_NAMES, // badge → {englishName: native name}

  // — Runtime only (never persisted) —
  _meta: new Map(), // cardId → render metadata
  _tmsCardPokemon: new Map(), // cardId → pokeName (for TMS counting)
  tmsGenFilter: 0,
  tmsSearchQ: '',
  _tmsOpenPoke: null,
  _tmsPopupAllCards: [],
};

// Restore the print sets. prunePrints keeps the first rule true on load: a print
// whose card is not ticked (a hand edit, a partial import) would otherwise show as owned
// on a card that is not.
state.ssPrints = new Set(prunePrints(storedTicks(SETCHKPRINTSTORE) || [], state.ssChecked));

// Restore the persisted TMS per-Pokémon card cache (array of [pokeName, card[], readAt, whole]),
// rebuilding the reverse cardId → pokeName index as we go.
(function restoreTmsCache() {
  const pc = storage.getJSON(TMSCACHESTORE, null);
  if (!Array.isArray(pc)) return;
  // Each entry must be a [name, cards[]] pair. Destructuring a non-array entry,
  // or calling .forEach on a non-array card list, throws at module load — which
  // takes the whole app down before it can render. Skip malformed entries.
  for (const pair of pc) {
    if (!Array.isArray(pair)) continue;
    const [k, v, readAt, whole] = pair;
    if (typeof k !== 'string' || !Array.isArray(v)) continue;
    const cards = v.filter(c => typeof c?.id === 'string'); // boot reads every id
    state.tmsPokeCache.set(k, cards);
    state.tmsCacheTimes.set(k, Number(readAt) || 0);
    // `whole` says whether the versions are in it. An older cache has none.
    if (whole === undefined ? looksUnread(cards) : !whole) state.tmsNoVersions.add(k);
    cards.forEach(c => state._tmsCardPokemon.set(c.id, k));
  }
})();

// ── PERSISTENCE (writes go through storage.js → quota-safe) ───────────────────
// A change to any shareable SETTING (pokémon list, filters, sort, mode) fires
// 'tcg:settings-changed', which keeps the page title in step (main.js).
function settingsChanged() {
  document.dispatchEvent(new CustomEvent('tcg:settings-changed'));
}

// The checklist is serialized in full on every write, and a write fires on every
// single card toggle — so "Select All" over a large Pokémon re-stringified a
// multi-thousand-entry Set once per card. Coalesce writes into one, and flush on
// pagehide so nothing is lost if the tab closes inside the window.
const WRITE_DEBOUNCE_MS = 250;

/**
 * Coalesce repeated calls of `put`, which writes one key, into a single one,
 * `WRITE_DEBOUNCE_MS` after the last change. Returns [save, flush, cancel]; `flush` writes any pending change
 * out NOW and must be called before anything reads the key back (exportData does),
 * `cancel` drops it — needed when the key is about to be removed outright.
 *
 * `put` serializes at WRITE time, not at save time, so the value written is
 * always the latest state — the point of coalescing is to stringify once, not
 * once per click.
 */
function debouncedWrite(put) {
  let timer = null;
  const write = () => {
    timer = null;
    put();
  };
  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const flush = () => {
    if (timer === null) return;
    clearTimeout(timer);
    write();
  };
  const save = () => {
    cancel();
    timer = setTimeout(write, WRITE_DEBOUNCE_MS);
  };
  return [save, flush, cancel];
}

const tickLists = new Map(); // storage key → take over a value another tab wrote
const ticksSynced = () => document.dispatchEvent(new CustomEvent('tcg:ticks-synced'));

// The tick lists that did not fit in storage the last time, and are only in memory:
// key → {write, listOf}. Tried again after the next change that is saved, when a list was
// deleted here or something changed in another tab, and when the page is hidden or closed.
const unsaved = new Map();

function retryUnsaved() {
  for (const { write } of [...unsaved.values()]) write();
}

/** The ticks that are not in storage, by the key they belong under: a backup needs them too. */
export const unsavedTicks = () => new Map([...unsaved].map(([key, { listOf }]) => [key, [...listOf()]]));

/** A backup has taken the place of the lists under these keys: they must not be written over it. */
export function dropUnsaved(keys) {
  for (const key of keys) unsaved.delete(key);
  if (!unsaved.size) storage.forgetFailures();
}

/**
 * The debounced write of one tick list, `listOf()`. Another open tab may have changed
 * the stored list, so a write applies only this tab's own ticks to it (ticks-model.js).
 * @param {() => boolean} [exists] false: what the list belongs to was deleted, write nothing
 */
function tickList(key, listOf, exists = () => true) {
  let base = new Set(storedTicks(key) || []);
  /** Bring the live list in line with `stored`; true when that changed it. */
  const take = stored => {
    const live = listOf(),
      merged = mergeTicks(stored, base, live);
    if (merged.size === live.size && [...merged].every(id => live.has(id))) return false;
    live.clear();
    for (const id of merged) live.add(id);
    return true;
  };
  tickLists.set(key, newValue => {
    let stored;
    try {
      stored = JSON.parse(newValue) ?? [];
    } catch {
      return false;
    }
    if (!Array.isArray(stored)) return false;
    const changed = take(stored);
    base = new Set(stored);
    return changed;
  });
  let changed = false;
  const tryWrite = () => {
    if (!exists()) return true;
    // Nothing stored any more: keep what this tab has, never empty a list by accident.
    const stored = storedTicks(key);
    changed = take(stored || base);
    // Also when the write fails: what another tab added is not this tab's own tick.
    if (stored) base = new Set(stored);
    if (!storage.setJSON(key, [...listOf()])) return false;
    base = new Set(listOf());
    return true;
  };
  const write = () => {
    let done = false;
    changed = false;
    try {
      done = tryWrite();
    } catch (err) {
      storage.fail(key, err); // storage was taken away while the app was open
    }
    if (!done) unsaved.set(key, { write, listOf });
    else if (unsaved.delete(key) && !unsaved.size) storage.forgetFailures();
    if (changed) ticksSynced();
    return done;
  };
  const [save, flush, cancel] = debouncedWrite(() => {
    if (write()) retryUnsaved(); // there is room again
  });
  return [
    save,
    flush,
    () => {
      cancel();
      unsaved.delete(key);
    },
  ];
}

/**
 * A card list with its prints, read from storage and written back on its own.
 * @param {{cards:string, prints:string}} keys
 * @param {() => boolean} exists as in tickList
 */
function tickPair(keys, exists) {
  const cards = new Set(storedTicks(keys.cards));
  // prunePrints: a print whose card is not ticked would show as owned on a card that is not.
  const prints = new Set(prunePrints(storedTicks(keys.prints) || [], cards));
  const [saveCards, flushCards, cancelCards] = tickList(keys.cards, () => cards, exists);
  const [savePrints, flushPrints, cancelPrints] = tickList(keys.prints, () => prints, exists);
  return {
    cards,
    prints,
    saveCards,
    savePrints,
    save() {
      saveCards();
      savePrints();
    },
    flush() {
      flushCards();
      flushPrints();
    },
    /** Its keys are gone: write nothing any more, and take nothing over. */
    drop() {
      cancelCards();
      cancelPrints();
      tickLists.delete(keys.cards);
      tickLists.delete(keys.prints);
    },
  };
}

function addAll(set, ids) {
  for (const id of ids) set.add(id);
}

// ── THE MASTER SETS ───────────────────────────────────────────────────────────

const msetLists = new Map(); // id → its ticks, for the sets that were looked at

/**
 * One Master set's own ticks. Always the same two Sets, whichever set is open, so an undo or
 * a tick from search lands in the set it was meant for.
 * @returns {{cards:Set<string>, prints:Set<string>, save:()=>void, flush:()=>void, drop:()=>void}}
 */
export function msetTicks(id) {
  const had = msetLists.get(id);
  if (had) return had;
  // The first set has no record to be deleted from under it: its ticks are what makes it exist.
  const ticks = tickPair(tickKeys(id), () => id === MAIN || msetExists(id));
  msetLists.set(id, ticks);
  return ticks;
}

/** What a set is made of, as it is now. */
export const msetOf = id =>
  id === state.msId && msetExists(id)
    ? {
        ...readStored(id),
        name: state.msName,
        pokes: state.pokemonList,
        parts: state.msParts,
        cameos: state.msCameos,
        langs: [...state.activeLangs],
      }
    : readStored(id);

const msetsChanged = (id, what) => document.dispatchEvent(new CustomEvent('tcg:msets-changed', { detail: { id, what } }));

/** Put a set's contents on `state`. */
function showMset(id) {
  const set = readStored(id),
    ticks = msetTicks(id);
  state.msId = id;
  state.msName = set.name;
  state.msParts = set.parts;
  state.msCameos = set.cameos;
  state.msOrder = set.order || OLD_ORDER;
  state.pokemonList = set.pokes;
  state.activeLangs = new Set(set.langs);
  state.checked = ticks.cards;
  state.msPrints = ticks.prints;
}

/** Make another set the current one. It draws nothing: main.js does, on entry. */
export function openMset(id) {
  if (id === state.msId) return;
  flushAll();
  showMset(id);
  settingsChanged();
}

/**
 * Change what a set is, open or not.
 * @param {Partial<import('./ui/mset-model.js').Mset>} change
 */
export function changeMset(id, change) {
  writeStored(id, readMset({ ...msetOf(id), ...change }));
  if (id === state.msId) showMset(id);
  settingsChanged();
  msetsChanged(
    id,
    'pokes' in change || 'parts' in change || 'cameos' in change
      ? 'cards'
      : 'langs' in change
        ? 'langs'
        : 'order' in change
          ? 'order'
          : 'name',
  );
}

/** @returns {string|null} the new set's id; null when there was no room for it */
export function addMset(set) {
  const id = freeId();
  if (!writeStored(id, readMset({ ...set, made: set.made || Date.now() }))) return null;
  if (id === state.msId) showMset(id);
  msetsChanged(id, 'added');
  return id;
}

/** Delete a set and its ticks. @returns {{set, cards:string[], prints:string[]}} for restoreMset */
export function deleteMset(id) {
  const ticks = msetTicks(id);
  const was = { set: msetOf(id), cards: [...ticks.cards], prints: [...ticks.prints] };
  for (const key of keysOfMset(id)) storage.remove(key);
  forgetMset(id);
  retryUnsaved(); // there may be room now
  msetsChanged(id, 'gone');
  return was;
}

function forgetMset(id) {
  msetLists.get(id)?.drop(); // or a write still waiting would bring its ticks back
  msetLists.delete(id);
  if (id !== state.msId) return;
  state.msOpen = false;
  showMset(msetIds()[0] || MAIN);
}

/** Undo of deleteMset. @returns {string|null} its id, another one than before */
export function restoreMset({ set, cards, prints }) {
  const id = addMset(set);
  if (!id) return null;
  const ticks = msetTicks(id);
  addAll(ticks.cards, cards);
  addAll(ticks.prints, prints);
  ticks.save();
  ticks.flush();
  msetsChanged(id, 'added');
  return id;
}

/** Another tab changed, made or deleted a set. */
function msetFromElsewhere(id) {
  if (!msetExists(id)) forgetMset(id);
  else if (id === state.msId) showMset(id);
  settingsChanged();
  msetsChanged(id, msetExists(id) ? 'cards' : 'gone');
}

msetIds().forEach(msetTicks); // all of them now, so a damaged list is reported at boot
// Start with the set that was ticked in last.
showMset([...state.lastPlaces.filter(p => p.mode === 'master').map(p => p.set || MAIN), ...msetIds()].find(msetExists) || MAIN);

/** For state.lastPlaces: the first set's place has no id, as when it was the only one. */
export const msetPlace = id => (id === MAIN ? { mode: 'master' } : { mode: 'master', set: id });

// ── THE BINDERS ───────────────────────────────────────────────────────────────

const binderLists = new Map(); // id → its lists, for the binders that were looked at

/**
 * One binder's own lists: the cards you chose, and in `owned` those you have. Always the same
 * Sets, whichever binder is open, as msetTicks.
 */
export function binderTicks(id) {
  const had = binderLists.get(id);
  if (had) return had;
  const keys = binderListKeys(id),
    exists = () => id === MAIN || binderExists(id);
  const lists = { ...tickPair(keys.ticks, exists), owned: tickPair(keys.owned, exists) };
  binderLists.set(id, lists);
  return lists;
}

const bindersChanged = (id, what) => document.dispatchEvent(new CustomEvent('tcg:binders-changed', { detail: { id, what } }));

/** Put a binder's lists on `state`. */
function showBinder(id) {
  const { cards, prints, owned } = binderTicks(id);
  state.bdId = id;
  state.tmsIncluded = cards;
  state.tmsPrints = prints;
  state.tmsOwned = owned.cards;
  state.tmsOwnedPrints = owned.prints;
}

/** Make another binder the current one. It draws nothing: main.js does, on entry. */
export function openBinder(id) {
  if (id === state.bdId) return;
  flushAll();
  showBinder(id);
  settingsChanged();
}

/** @returns {string|null} the new binder's id; null when there was no room for it */
export function addBinder({ name, made }) {
  const id = freeBinderId();
  if (!writeBinder(id, readBinder({ name, made: made || Date.now() }))) return null;
  bindersChanged(id, 'added');
  return id;
}

export function nameBinder(id, name) {
  writeBinder(id, readBinder({ ...storedBinder(id), name }));
  settingsChanged();
  bindersChanged(id, 'name');
}

/** Delete a binder with its lists. @returns {object} for restoreBinder */
export function deleteBinder(id) {
  const { cards, prints, owned } = binderTicks(id);
  const was = {
    binder: storedBinder(id),
    known: tmsOwnedKnown(id),
    cards: [...cards],
    prints: [...prints],
    owned: { cards: [...owned.cards], prints: [...owned.prints] },
  };
  for (const key of keysOfBinder(id)) storage.remove(key);
  forgetBinder(id);
  retryUnsaved();
  bindersChanged(id, 'gone');
  return was;
}

function forgetBinder(id) {
  const lists = binderLists.get(id);
  lists?.drop();
  lists?.owned.drop();
  binderLists.delete(id);
  if (id !== state.bdId) return;
  state.bdOpen = false;
  showBinder(binderIds()[0] || MAIN);
}

/** Undo of deleteBinder. @returns {string|null} its id, another one than before */
export function restoreBinder({ binder, known, cards, prints, owned }) {
  const id = addBinder(binder);
  if (!id) return null;
  const lists = binderTicks(id);
  addAll(lists.cards, cards);
  addAll(lists.prints, prints);
  addAll(lists.owned.cards, owned.cards);
  addAll(lists.owned.prints, owned.prints);
  lists.save();
  lists.flush();
  if (known) {
    lists.owned.save();
    lists.owned.flush();
  }
  bindersChanged(id, 'added');
  return id;
}

/** Another tab named, made or deleted a binder. */
function binderFromElsewhere(id) {
  if (!binderExists(id)) forgetBinder(id);
  settingsChanged();
  bindersChanged(id, binderExists(id) ? 'name' : 'gone');
}

binderIds().forEach(binderTicks);

/** Is there no list, no tick, and none that could not be read? Then there is nothing to lose. */
export const hasNoLists = () =>
  !damagedLists.size &&
  !state.ssChecked.size &&
  !msetIds().length &&
  !binderIds().length &&
  !msetTicks(state.msId).cards.size &&
  !binderTicks(state.bdId).cards.size;

showBinder([...state.lastPlaces.filter(p => p.mode === 'tms').map(p => p.set || MAIN), ...binderIds()].find(binderExists) || MAIN);

/** For state.lastPlaces, as msetPlace. */
export const binderPlace = id => (id === MAIN ? { mode: 'tms' } : { mode: 'tms', set: id });

/** Is a card chosen for any binder? For what must not lose a card: the shared card lists. */
export const chosenAnywhere = { has: id => [...binderLists.values()].some(b => b.cards.has(id)) };

// Same treatment, same reason: saveTmsCache re-stringified the entire multi-Pokémon card cache — the
// biggest blob the app writes — on every popup fetch.
const [saveTmsCacheInner, flushTmsCache, cancelTmsCache] = debouncedWrite(() =>
  storage.setJSON(
    TMSCACHESTORE,
    [...state.tmsPokeCache].map(([k, v]) => [k, v, state.tmsCacheTimes.get(k) || 0, !state.tmsNoVersions.has(k)]),
  ),
);
// Same treatment as the other two checklists: one write per burst of ticks, not one per tick.
const [saveSetChkInner, flushSetChk] = tickList(SETCHKSTORE, () => state.ssChecked);
// The print sets change on the same clicks as their card sets, so they are debounced the
// same way and flushed alongside them.
const [saveSsPrintsInner, flushSsPrints] = tickList(SETCHKPRINTSTORE, () => state.ssPrints);

export { flushTmsCache, flushSetChk };
/** The current Master set's ticks. */
export function saveChk() {
  msetTicks(state.msId).saveCards();
}
// Print sets. No event of their own: each is only ever saved together with its card
// set, whose save already fires the event the UI listens for.
export function saveMsPrints() {
  msetTicks(state.msId).savePrints();
}
export function saveSsPrints() {
  saveSsPrintsInner();
}

/** Write every pending debounced blob out, and try again what did not fit before. */
export function flushAll() {
  for (const ticks of msetLists.values()) ticks.flush();
  for (const { flush, owned } of binderLists.values()) {
    flush();
    owned.flush();
  }
  flushTmsCache();
  flushSetChk();
  flushSsPrints();
  retryUnsaved();
}

if (typeof window !== 'undefined') {
  // pagehide covers the bfcache case that 'unload' misses; visibilitychange
  // catches a tab being backgrounded on mobile, where pagehide may not fire.
  window.addEventListener('pagehide', flushAll);
  // Another tab wrote a list: take its ticks over now. This tab's unsaved ones stay.
  window.addEventListener('storage', e => {
    if (tickLists.get(e.key)?.(e.newValue)) ticksSynced();
    const id = idOfDefinition(e.key);
    if (id) msetFromElsewhere(id);
    // The first binder may have no record: its list going is what says it was deleted.
    const binder = idOfBinder(e.key) || (e.key === TMSSTORE && !binderExists(MAIN) && MAIN);
    if (binder) binderFromElsewhere(binder);
    retryUnsaved(); // it may have made room
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
}
export function saveMode() {
  storage.set(MODESTORE, state.appMode);
  settingsChanged();
}
export function saveTmsFilter() {
  storage.setJSON(TMSFILTERSTORE, [...state.tmsActiveLangs]);
  settingsChanged();
}
export function saveStandInArt() {
  storage.set(STANDINSTORE, state.standInArt ? 'on' : 'off');
}
export function savePokeNames() {
  storage.set(POKENAMESTORE, state.pokeNames);
}
export function saveCardGlow() {
  storage.set(CARDGLOWSTORE, state.cardGlow ? 'card' : 'theme');
}
export function saveAlsoIn() {
  storage.set(ALSOINSTORE, state.showAlsoIn ? 'on' : 'off');
}
export function savePriceCur() {
  storage.set(PRICECURSTORE, state.priceCur);
}
export function savePriceKind() {
  storage.set(PRICEKINDSTORE, state.priceKind);
}
/**
 * The user ticked or unticked cards in `place`. Each mode calls it where it saves its ticks,
 * so ticks that come from another tab or a migration do not count.
 */
export function rememberPlace(place) {
  restorePlaces(tickedIn(state.lastPlaces, place));
}
/** Go back to an earlier `state.lastPlaces`: the tick since was not meant as one. */
export function restorePlaces(places) {
  state.lastPlaces = places;
  storage.setJSON(LASTPLACESTORE, places);
}
/** Hold on to the place Home chose itself, or opening another set would change it. */
export function settlePlace(place) {
  state.lastPlaces = lastResort(state.lastPlaces, place);
  if (!readPlaces(storage.getJSON(LASTPLACESTORE, null)).length) storage.setJSON(LASTPLACESTORE, state.lastPlaces);
}
export function saveListView() {
  storage.set(LISTVIEWSTORE, state.listView ? 'list' : 'grid');
}
export function savePrintView() {
  storage.set(PRINTVIEWSTORE, state.printView);
  settingsChanged();
}
// Single set. The chosen set is a shareable SETTING (it rides the #s= hash); the
// checklist is data, so it is debounced like the other two.
export function saveSetTarget() {
  storage.set(SETTARGETSTORE, state.ssTarget || '');
  settingsChanged();
}
export function saveSetChk() {
  saveSetChkInner();
}
// Picker chrome only — deliberately NOT settingsChanged(), so it stays out of the
// shareable session hash. Same call as SETNAVSTORE's open/closed state.
export function saveSetPicker() {
  storage.setJSON(SETPICKERSTORE, { lang: state.ssPickerLang, asc: state.ssPickerAsc });
}
export function saveSetGalleries() {
  storage.setJSON(SETGALLERYSTORE, [...state.ssGalleries]);
}
export function saveTmsCache() {
  saveTmsCacheInner();
}
export function removeTmsCache() {
  // Drop the pending write first, or the debounce would resurrect the blob a
  // quarter-second after the user cleared it.
  cancelTmsCache();
  storage.remove(TMSCACHESTORE);
}

/**
 * Save the cards and prints chosen for a binder. Fires 'tcg:tms-changed' rather than touching
 * the UI, so state.js stays free of rendering. The WRITE is debounced; the EVENT is not:
 * deferring it would leave the Print menu's numbers behind the click that caused it.
 */
export function saveTms(id = state.bdId) {
  binderTicks(id).save();
  document.dispatchEvent(new CustomEvent('tcg:tms-changed'));
}

/** Save what you have in a binder: cards and prints. */
export function saveTmsOwned(id = state.bdId) {
  binderTicks(id).owned.save();
  document.dispatchEvent(new CustomEvent('tcg:tms-changed'));
}
/** Has this binder ever been told what is owned? Not after an update, or an older backup. */
export const tmsOwnedKnown = (id = state.bdId) => id !== MAIN || storage.has(TMSOWNEDSTORE);
/** Say so now, whatever is owned. */
export function settleTmsOwned(id = state.bdId) {
  saveTmsOwned(id);
  binderTicks(id).owned.flush();
}
export function saveBinderSort() {
  storage.set(BINDERSORTSTORE, state.tmsSort);
}

// ── EN CARD-DATA CACHE (24h TTL, enforced by masterset.buildAll) ──────────────
// There is one, of the Master set opened last: `of` says for which Pokémon and parts it is.
const cacheOf = () => listKey({ pokes: state.pokemonList, parts: state.msParts, cameos: state.msCameos });
/** @returns the cache blob {ts, cards, ...} or null if absent, malformed or another set's. */
export function loadCache() {
  const d = storage.getJSON(CACHESTORE, null);
  return d && d.ts && d.cards && d.of === cacheOf() ? d : null;
}
/** Not over the whole list of another set when this one lacks versions: it is read again anyway. */
export function saveCache(d) {
  const other = gapsOf(d).length ? storage.getJSON(CACHESTORE, null) : null;
  if (Array.isArray(other?.cards) && other.of !== cacheOf() && !gapsOf(other).length) return;
  // A CACHESTORE bump orphans the previous version's blob, which is the single largest
  // value in localStorage — drop it before writing, or the quota banner pays for it.
  storage
    .keys('tcgData')
    .filter(k => k !== CACHESTORE)
    .forEach(storage.remove);
  storage.setJSON(CACHESTORE, { ts: Date.now(), of: cacheOf(), ...d });
}
/** Remove all EN card-data cache entries (current + any old versions: tcgData*). */
export function clearCardCache() {
  storage.keys('tcgData').forEach(storage.remove);
}
