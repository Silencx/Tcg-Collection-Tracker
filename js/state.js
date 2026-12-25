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
  CHKSTORE,
  POKESTORE,
  FILTERSTORE,
  CACHESTORE,
  SORTSTORE,
  MODESTORE,
  TMSSTORE,
  TMSOWNEDSTORE,
  TMSOWNEDPRINTSTORE,
  BINDERSORTSTORE,
  TMSFILTERSTORE,
  TMSCACHESTORE,
  SETTARGETSTORE,
  SETCHKSTORE,
  SETPICKERSTORE,
  CHKPRINTSTORE,
  SETCHKPRINTSTORE,
  TMSPRINTSTORE,
  PRINTVIEWSTORE,
  STANDINSTORE,
  PRICECURSTORE,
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
import { readAlsoIn } from './ui/also-in-model.js';
import { prunePrints } from './ui/prints-model.js';
import { lastResort, readPlaces, tickedIn } from './ui/home-model.js';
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

// ── THE STATE OBJECT ──────────────────────────────────────────────────────────
export const state = {
  // — Master Set, persisted —
  checked: new Set(storedTicks(CHKSTORE)), // Set<cardId>
  pokemonList: persistedArray(POKESTORE, null) || [...DEFAULT_POKEMON],
  // English only on a fresh profile. The grid renders one tile PER LANGUAGE per card
  // (12 badges), so an all-on default buried the cards most people actually want under
  // eleven other printings. Extra languages are added from the language picker.
  activeLangs: new Set(persistedArray(FILTERSTORE, ['EN'])), // MS language filter
  sortDesc: storage.get(SORTSTORE) !== 'asc', // true = newest sets first (default)
  // Boot ALWAYS lands on the dashboard — a product decision, not a fallback. MODESTORE
  // is still written on every switch, because the mode is part of the shareable session
  // (io.js encodeSession) and of the export envelope; it is simply not read back as a
  // landing preference. A "#s=" link's mode DOES win: applySession runs after this
  // module is initialised and before the first render.
  appMode: DEFAULT_MODE,

  // — True Master Set, persisted —
  tmsIncluded: new Set(storedTicks(TMSSTORE)), // Set<cardId>, the cards CHOSEN for My binder
  tmsOwned: new Set(storedTicks(TMSOWNEDSTORE)), // Set<cardId>, those you have (ui/binder-model.js)
  tmsBySet: storage.get(BINDERSORTSTORE) === 'set', // My binder's order: by set, or by Pokémon
  tmsActiveLangs: new Set(tmsFilter), // TMS sticky lang filter
  tmsPokeCache: new Map(), // pokeName → card[] (restored below)
  tmsCacheTimes: new Map(), // pokeName → when that list was read; 0 or absent = read it again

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
  ssPickerLang: pickerPrefs.lang || 'en',
  ssPickerAsc: !!pickerPrefs.asc, // false = newest first, matching sortDesc

  // — Per-print tracking, persisted (see js/ui/prints-model.js) —
  // One print set per card checklist, ids `${cardId}#${printKey}`. Filled below, once the
  // card sets exist, because a print whose card is not ticked is dropped on the way in.
  msPrints: new Set(), // Set<printId>, Master Set     (beside `checked`)
  ssPrints: new Set(), // Set<printId>, Single set     (beside `ssChecked`)
  tmsPrints: new Set(), // Set<printId>, My binder, chosen (beside `tmsIncluded`)
  tmsOwnedPrints: new Set(), // Set<printId>, My binder, owned (beside `tmsOwned`)
  // 'off' | 'chips' | 'tiles'. A shareable setting, like the language filters.
  standInArt: storage.get(STANDINSTORE) !== 'off', // show another language's scan when there is none
  priceCur: (v => (isValidPriceCur(v) ? v : DEFAULT_PRICE_CUR))(storage.get(PRICECURSTORE)), // 'eur' | 'usd' | 'off'
  showAlsoIn: readAlsoIn(storage.get(ALSOINSTORE)), // true | false | null = nobody has answered (ui/also-in.js)
  printView: (v => (isValidPrintView(v) ? v : DEFAULT_PRINT_VIEW))(storage.get(PRINTVIEWSTORE)),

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
state.msPrints = new Set(prunePrints(storedTicks(CHKPRINTSTORE) || [], state.checked));
state.ssPrints = new Set(prunePrints(storedTicks(SETCHKPRINTSTORE) || [], state.ssChecked));
state.tmsPrints = new Set(prunePrints(storedTicks(TMSPRINTSTORE) || [], state.tmsIncluded));
state.tmsOwnedPrints = new Set(prunePrints(storedTicks(TMSOWNEDPRINTSTORE) || [], state.tmsOwned));

// Restore the persisted TMS per-Pokémon card cache (array of [pokeName, card[], readAt]),
// rebuilding the reverse cardId → pokeName index as we go.
(function restoreTmsCache() {
  const pc = storage.getJSON(TMSCACHESTORE, null);
  if (!Array.isArray(pc)) return;
  // Each entry must be a [name, cards[]] pair. Destructuring a non-array entry,
  // or calling .forEach on a non-array card list, throws at module load — which
  // takes the whole app down before it can render. Skip malformed entries.
  for (const pair of pc) {
    if (!Array.isArray(pair)) continue;
    const [k, v, readAt] = pair;
    if (typeof k !== 'string' || !Array.isArray(v)) continue;
    const cards = v.filter(c => typeof c?.id === 'string'); // boot reads every id
    state.tmsPokeCache.set(k, cards);
    state.tmsCacheTimes.set(k, Number(readAt) || 0);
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
 * Coalesce repeated writes of one key into a single one, `WRITE_DEBOUNCE_MS` after
 * the last change. Returns [save, flush, cancel]; `flush` writes any pending change
 * out NOW and must be called before anything reads the key back (exportData does),
 * `cancel` drops it — needed when the key is about to be removed outright.
 *
 * `serialize` is called at WRITE time, not at save time, so the value written is
 * always the latest state — the point of coalescing is to stringify once, not
 * once per click.
 */
function debouncedWrite(key, serialize, put = () => storage.setJSON(key, serialize())) {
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

/**
 * The debounced write of one tick list, `state[prop]`. Another open tab may have changed
 * the stored list, so a write applies only this tab's own ticks to it (ticks-model.js).
 */
function tickList(key, prop) {
  let base = new Set(storedTicks(key) || []);
  /** Bring the live list in line with `stored`; true when that changed it. */
  const take = stored => {
    const live = state[prop],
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
  return debouncedWrite(key, null, () => {
    // Nothing stored any more: keep what this tab has, never empty a list by accident.
    const changed = take(storedTicks(key) || base);
    if (storage.setJSON(key, [...state[prop]])) base = new Set(state[prop]);
    if (changed) ticksSynced();
  });
}

const [saveChkInner, flushChk] = tickList(CHKSTORE, 'checked');
// Same treatment, same reason: saveTms fired on every single card click in the TMS
// popup, and saveTmsCache re-stringified the entire multi-Pokémon card cache — the
// biggest blob the app writes — on every popup fetch.
const [saveTmsInner, flushTms] = tickList(TMSSTORE, 'tmsIncluded');
const [saveTmsCacheInner, flushTmsCache, cancelTmsCache] = debouncedWrite(TMSCACHESTORE, () =>
  [...state.tmsPokeCache].map(([k, v]) => [k, v, state.tmsCacheTimes.get(k) || 0]),
);
// Same treatment as the other two checklists: one write per burst of ticks, not one per tick.
const [saveSetChkInner, flushSetChk] = tickList(SETCHKSTORE, 'ssChecked');
// The print sets change on the same clicks as their card sets, so they are debounced the
// same way and flushed alongside them.
const [saveMsPrintsInner, flushMsPrints] = tickList(CHKPRINTSTORE, 'msPrints');
const [saveSsPrintsInner, flushSsPrints] = tickList(SETCHKPRINTSTORE, 'ssPrints');
const [saveTmsPrintsInner, flushTmsPrints] = tickList(TMSPRINTSTORE, 'tmsPrints');
const [saveTmsOwnedInner, flushTmsOwned] = tickList(TMSOWNEDSTORE, 'tmsOwned');
const [saveTmsOwnedPrintsInner, flushTmsOwnedPrints] = tickList(TMSOWNEDPRINTSTORE, 'tmsOwnedPrints');

export { flushChk, flushTms, flushTmsCache, flushSetChk };
export function saveChk() {
  saveChkInner();
}
// Print sets. No event of their own: each is only ever saved together with its card
// set, whose save already fires the event the UI listens for.
export function saveMsPrints() {
  saveMsPrintsInner();
}
export function saveSsPrints() {
  saveSsPrintsInner();
}
export function saveTmsPrints() {
  saveTmsPrintsInner();
}

/** Write every pending debounced blob out. */
export function flushAll() {
  flushChk();
  flushTms();
  flushTmsCache();
  flushSetChk();
  flushMsPrints();
  flushSsPrints();
  flushTmsPrints();
  flushTmsOwned();
  flushTmsOwnedPrints();
}

if (typeof window !== 'undefined') {
  // pagehide covers the bfcache case that 'unload' misses; visibilitychange
  // catches a tab being backgrounded on mobile, where pagehide may not fire.
  window.addEventListener('pagehide', flushAll);
  // Another tab wrote a list: take its ticks over now. This tab's unsaved ones stay.
  window.addEventListener('storage', e => {
    if (tickLists.get(e.key)?.(e.newValue)) ticksSynced();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
}
export function savePoke() {
  storage.setJSON(POKESTORE, state.pokemonList);
  settingsChanged();
}
export function saveFilter() {
  storage.setJSON(FILTERSTORE, [...state.activeLangs]);
  settingsChanged();
}
export function saveSort() {
  storage.set(SORTSTORE, state.sortDesc ? 'desc' : 'asc');
  settingsChanged();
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
export function saveAlsoIn() {
  storage.set(ALSOINSTORE, state.showAlsoIn ? 'on' : 'off');
}
export function savePriceCur() {
  storage.set(PRICECURSTORE, state.priceCur);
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
 * Save TMS includes. Fires 'tcg:tms-changed' rather than touching the UI, so state.js
 * stays free of rendering; tms.js listens and updates the "Print Selected (n)" button.
 */
export function saveTms() {
  // The WRITE is debounced; the EVENT is not: deferring it would leave the button a
  // quarter-second behind the click that caused it.
  saveTmsInner();
  document.dispatchEvent(new CustomEvent('tcg:tms-changed'));
}

/** Save what you have in My binder: cards and prints. */
export function saveTmsOwned() {
  saveTmsOwnedPrintsInner();
  saveTmsOwnedInner();
  document.dispatchEvent(new CustomEvent('tcg:tms-changed'));
}
/** Has My binder ever been told what is owned? Not after an update, or an older backup. */
export const tmsOwnedKnown = () => storage.has(TMSOWNEDSTORE);
/** Say so now, whatever is owned. */
export function settleTmsOwned() {
  saveTmsOwned();
  flushTmsOwned();
}
export function saveBinderSort() {
  storage.set(BINDERSORTSTORE, state.tmsBySet ? 'set' : 'poke');
}

// ── EN CARD-DATA CACHE (24h TTL, enforced by masterset.buildAll) ──────────────
/** @returns the cache blob {ts, cards, ...} or null if absent/malformed. */
export function loadCache() {
  const d = storage.getJSON(CACHESTORE, null);
  return d && d.ts && d.cards ? d : null;
}
export function saveCache(d) {
  // A CACHESTORE bump orphans the previous version's blob, which is the single largest
  // value in localStorage — drop it before writing, or the quota banner pays for it.
  storage
    .keys('tcgData')
    .filter(k => k !== CACHESTORE)
    .forEach(storage.remove);
  storage.setJSON(CACHESTORE, { ts: Date.now(), ...d });
}
/** Remove all EN card-data cache entries (current + any old versions: tcgData*). */
export function clearCardCache() {
  storage.keys('tcgData').forEach(storage.remove);
}
