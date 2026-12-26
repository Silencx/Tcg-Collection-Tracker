// =============================================================================
// main.js — application boot + event wiring.
//
// Boots the app (storage-quota handler, notifications, session restore, id
// migrations, palette), owns mode switching (applyModeUI / MODE_ENTER), and publishes
// the inline-handler manifest.
//
// INLINE-HANDLER BRIDGE: index.html uses inline `onclick="fn()"` attributes, and
// module scope is not global, so each such handler must be published on `window` in
// the GLOBAL HANDLERS block below. That block is the single, explicit list of every
// function the markup expects to exist — treat it as the wiring manifest.
// =============================================================================

import { state, saveMode, damagedLists, clearCardCache } from './state.js';
import * as storage from './storage.js';
import { PALETTE_KEY, POKESTORE, DEFAULT_MODE, isValidMode } from './config.js';
import {
  buildAll,
  renderPokeChips,
  updateSortBtn,
  clearCache,
  doRefresh,
  openPokemonPicker,
  resetAll,
  selectAll,
  toggleSort,
  syncMasterTicks,
  showMasterView,
  onPokemonListChanged,
  rerenderMaster,
} from './ui/masterset.js';
import { closePreview } from './ui/preview.js';
import { closeTmsPopup } from './ui/tms.js';
import { renderBinder, syncBinder, showBinderView, untickBinder, resetTms, clearTmsCache } from './ui/binder.js';
import { printSelected, printChecklist, printTmsSelected, printTmsChecklist, printSetSelected, printSetChecklist } from './ui/print.js';
import { installStorageQuotaHandler } from './ui/banners.js';
import { installSymbolFallback } from './ui/symbol-fallback.js';
import {
  exportData,
  importData,
  shareSession,
  openSharedView,
  takeSessionFromUrl,
  acceptsSession,
  applySession,
  migrateCheckedOnBoot,
} from './ui/io.js';
import { showFirstRunModal } from './ui/onboarding.js';
import { initSetNav, toggleSetNav, setNavApplyMode } from './ui/setnav.js';
import { toggleCollapseAll } from './ui/collapse.js';
import { collapseButtonLabel } from './ui/collapse-model.js';
import { initNotify, record as recordNotice } from './ui/notify.js';
import { initHScroll } from './ui/hscroll.js';
import { renderDashboard, setHomeView } from './ui/dashboard.js';
import { initMenus } from './ui/menus.js';
import { renderSetMode, selectAllSet, resetSet, openSetName, syncSetTicks, showSetView } from './ui/setmode.js';
import { setPrintView, setStandInArt, swapPrintView, syncPrintViewUI } from './ui/printview.js';
import { initPrices, setPriceCur, swapPriceCur, syncPriceUI } from './ui/prices.js';
import { setAlsoIn, syncAlsoInUI } from './ui/also-in.js';
import { initSearch } from './ui/search.js';
import { initSetTotal } from './ui/set-total.js';
import { initUndo } from './ui/undo.js';
import { migrateJpIdsOnBoot, refreshJpCacheOnBoot } from './ui/jp-migrate.js';
import { loadSpecies } from './api/species.js';
import { mergeNativeNames } from './api/species-model.js';

// LOAD-BEARING: setPalette clears the previous theme with classList.remove(...PALETTES),
// so a palette missing from this list can be added but never removed. It must stay in
// step with the body.palette-* rules in css/style.css and with the .theme-grid picker
// in index.html — tests/palette-manifest.test.mjs asserts all three agree, because
// "added the CSS, forgot this array" is a silent, one-way bug.
const PALETTES = ['palette-ocean', 'palette-dusk', 'palette-fire', 'palette-mono', 'palette-dark'];

// ── COLOUR PALETTE ────────────────────────────────────────────────────────────
/**
 * Mark the active option by its data-palette, not by element identity.
 *
 * The picker used to be duplicated once per mode control row (applyModeUI hides
 * whichever row is inactive, so a single copy inside one of them would vanish in the
 * other mode); it now lives once in the header settings panel. Matching on the value
 * rather than on `this` survives either arrangement.
 */
function markPaletteActive(cls) {
  document.querySelectorAll('.theme-opt[data-palette]').forEach(b => {
    b.classList.toggle('active', b.dataset.palette === cls);
    b.setAttribute('aria-pressed', b.dataset.palette === cls);
  });
}

/**
 * Apply a palette class to <body>, mark the swatch active, persist the choice.
 * `btn` is unused — the markup passes `this` and markPaletteActive matches on
 * data-palette so every copy of the picker stays in sync — but the parameter stays
 * because index.html's inline onclick= attributes supply it.
 */
function setPalette(btn, cls) {
  applyPaletteClass(cls);
  storage.set(PALETTE_KEY, cls); // writing (even '') opts out of the OS default
}

/** '' (Forest) or 'palette-dark', per the OS setting. Used only when nothing is stored. */
function systemPalette() {
  if (typeof matchMedia !== 'function') return '';
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'palette-dark' : '';
}

function applyPaletteClass(cls) {
  document.body.classList.remove(...PALETTES);
  if (cls) document.body.classList.add(cls);
  markPaletteActive(cls);
}

/**
 * Restore the saved palette on load (prevents a flash of the default theme), falling
 * back to the OS preference when the user has never picked one.
 *
 * The null check is the whole point: storage.get returns null for "never chose" and ''
 * for "chose Forest", and the old `|| ''` collapsed the two — which is the only reason
 * prefers-color-scheme could not be honoured before. Same null-vs-value shape setnav.js
 * uses for the panel's open default.
 *
 * The resolved value is deliberately NOT written back. Persisting it would freeze the
 * choice at whatever the OS happened to be on the first visit; leaving PALETTE_KEY unset
 * keeps following the OS until a swatch is clicked, which writes and wins permanently.
 */
function restorePalette() {
  const saved = storage.get(PALETTE_KEY);
  applyPaletteClass(saved === null ? systemPalette() : saved);

  if (typeof matchMedia !== 'function') return;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (storage.get(PALETTE_KEY) !== null) return; // an explicit choice outranks the OS
    applyPaletteClass(systemPalette());
  });
}

// ── MODE SHELL ────────────────────────────────────────────────────────────────
//
// This was thirteen `isTms ? … : …` ternaries, every one of which really meant "not TMS
// ⇒ Master". A third mode would have inherited Master's toolbar, Master's filter bar,
// the Pokémon bar and #dyn — silently, because nothing in the shape of the code said
// two was the limit. Three tables and one loop instead: adding a mode is one row in
// each, and forgetting a row hides an element rather than showing the wrong one.

/**
 * Every element mode switching can show → the `display` that shows it. '' means "whatever
 * the stylesheet says".
 */
const MODE_PANELS = {
  // 'block', not '': these three are display:none in the stylesheet so they cannot flash
  // before applyModeUI runs, and '' would resolve straight back to that.
  dash: 'block',
  'tms-app': 'block',
  'set-app': 'block',
  dyn: '',
  'ms-title': '',
  // The row under the tabs.
  'poke-bar': '',
  'tms-filter-bar': '',
  'set-bar': '',
  'dash-bar': '',
  stats: '',
  'ms-view': '',
  'set-view': '',
  'tms-view': '',
  'lang-bar': '',
  // The menus, and what is in them.
  'filter-menu': '',
  'print-menu': '',
  'print-items': '',
  'print-master': '',
  'print-tms': '',
  'print-set': '',
  'home-switch': '',
  'more-master': '',
  'more-set': '',
  'more-tms': '',
  'settings-master-only': '',
  'settings-tms-only': '',
  // The open set's bar at the bottom.
  'set-status-bar': 'block',
};

/** Which of the above each mode shows. Anything not listed is hidden. */
const MODE_VISIBLE = {
  dash: ['dash', 'dash-bar', 'home-switch'],
  master: [
    ...['poke-bar', 'stats', 'ms-view', 'lang-bar', 'ms-title', 'dyn'],
    ...['filter-menu', 'print-menu', 'print-items', 'print-master', 'more-master', 'settings-master-only'],
  ],
  // js/ui/binder.js hides the switch again while the binder is empty or cards are added.
  tms: ['tms-filter-bar', 'stats', 'tms-view', 'tms-app', 'print-menu', 'print-items', 'print-tms', 'more-tms', 'settings-tms-only'],
  // renderSetMode hides what needs an open set again while the list of sets is showing
  // (OPEN_SET_PARTS in js/ui/setmode.js).
  set: ['set-bar', 'stats', 'set-view', 'set-app', 'print-menu', 'print-items', 'print-set', 'more-set', 'set-status-bar'],
};

/** Mode-switch button id → the mode it selects. */
const MODE_BUTTONS = { 'btn-mode-dash': 'dash', 'btn-mode-master': 'master', 'btn-mode-tms': 'tms', 'btn-mode-set': 'set' };

/**
 * The h1 and the document title, per mode. BOTH are functions: Master sets' titles depend
 * on the Pokémon list, and an open set's on the set. Neither changes on a mode switch, so
 * 'tcg:settings-changed' and 'tcg:set-loaded' re-apply this (see finishBoot).
 */
const MODE_TITLE = {
  dash: { h1: () => 'Home', doc: () => 'Pokémon TCG Collection Tracker' },
  master: {
    h1: () => `Master sets: ${state.pokemonList.join(', ')}`,
    doc: () => (state.pokemonList.length ? `${state.pokemonList.join(', ')} — Master sets` : 'Master sets — Pokémon TCG'),
  },
  tms: { h1: () => 'My binder', doc: () => 'My Binder — Pokémon TCG' },
  set: { h1: () => openSetName() || 'Sets', doc: () => (openSetName() ? `${openSetName()} — Set Checklist` : 'Sets — Pokémon TCG') },
};

/** Cosmetic half of mode switching: which chrome and which render container are shown. */
function applyModeUI(mode) {
  const visible = MODE_VISIBLE[mode] || MODE_VISIBLE[DEFAULT_MODE];
  for (const [id, shown] of Object.entries(MODE_PANELS)) {
    // Guarded: #tms-app and #dash exist in the markup, but a partial page (tests, a
    // future trimmed build) should skip rather than throw.
    const el = document.getElementById(id);
    if (el) el.style.display = visible.includes(id) ? shown : 'none';
  }
  for (const [id, m] of Object.entries(MODE_BUTTONS)) {
    const btn = document.getElementById(id);
    btn.classList.toggle('active', mode === m);
    if (mode === m) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  document.body.dataset.mode = mode; // for the stylesheet: a phone's bar differs per mode
  setNavApplyMode(mode);
  syncPrintViewUI(); // the chips/tiles switch belongs to the three checklist modes only
  syncPriceUI(); // and so does the € / $ one
}

function applyModeTitle(mode) {
  const t = MODE_TITLE[mode] || MODE_TITLE[DEFAULT_MODE];
  const h = document.getElementById('page-title');
  if (h) h.textContent = t.h1();
  document.title = t.doc();
}

// Whether Master Set's heavy render has run this session. applyModeUI only toggles
// `display`, so the rendered grid stays in the DOM and is not rebuilt on every visit.
let masterRendered = false;

/**
 * The render half, one entry per mode. This was an unguarded `else` meaning Master,
 * so ANY unrecognised mode fired a full buildAll() — a network fetch and a 776-tile
 * DOM build — for a view that was not even on screen.
 */
const MODE_ENTER = {
  // Cheap, and it reads state.checked, which changes while you are away in Master mode.
  // So it re-renders on every entry rather than caching like the two below.
  dash: () => renderDashboard(),
  // The first-run Pokémon picker is asked HERE, not at boot. state.pokemonList is a
  // Master-sets concept — Home, My binder and Sets neither read nor write it —
  // so blocking the whole app on it made every first-time visitor name a Pokémon line
  // before they could see the dashboard they had actually landed on. Cancelling returns
  // to Home and saves nothing, so the question is asked again next time.
  master: () => {
    if (storage.get(POKESTORE) === null) {
      showFirstRunModal(enterMaster, () => setMode('dash'));
      return;
    }
    enterMaster();
  },
  tms: () => renderBinder(),
  // Async and NOT awaited: it fetches, and setMode is called from an inline onclick.
  // It paints its own loading state and its own failure state, so there is nothing
  // useful for a caller to wait on. Idempotent, so a re-entry is safe.
  set: () => renderSetMode(),
};

/**
 * Master set's real entry, split out so the first-run picker can call it as its
 * completion callback. renderPokeChips/applyModeTitle run again because the picker
 * resolves AFTER setMode has already painted the chrome from the old (empty) list.
 */
function enterMaster() {
  renderPokeChips();
  applyModeTitle('master');
  if (!masterRendered) {
    masterRendered = true;
    buildAll(false);
  } else syncMasterTicks(); // another tab may have ticked while this mode was away
}

// Where each mode was scrolled to. The page is one scroller, so without this Home opened
// halfway down after a look at Master set, and Master set lost its place.
const scrolled = {}; // mode → {y, set}
const openedSet = mode => (mode === 'set' ? state.ssTarget : null);

function restoreScroll(mode, rendered) {
  const was = scrolled[mode];
  // Another set than last time, chosen on Home, starts at the top.
  const y = was && was.set === openedSet(mode) ? was.y : 0;
  window.scrollTo(0, y);
  const at = window.scrollY;
  if (at >= y - 1) return;
  // Too short until the rest is drawn. Not when the user has scrolled or left meanwhile.
  rendered?.then?.(() => {
    if (state.appMode === mode && window.scrollY === at) window.scrollTo(0, y);
  });
}

/**
 * Persist + cosmetic switch + the relevant render for the chosen mode.
 * @param {string} mode
 * @param {string} [view] open it on this All / Missing / Owned view (Home's button)
 */
function setMode(mode, view) {
  // An inline onclick in index.html is the only caller, but a stale bookmarked handler
  // or a future caller passing junk must not leave the app in a mode nothing renders.
  if (!isValidMode(mode)) return;
  scrolled[state.appMode] = { y: window.scrollY, set: openedSet(state.appMode) };
  if (view) {
    delete scrolled[mode]; // other cards than last time, so from the top
    if (mode === 'master') showMasterView(view);
    if (mode === 'set') showSetView(view);
    if (mode === 'tms') showBinderView(view);
  }
  state.appMode = mode;
  saveMode();
  applyModeUI(mode);
  applyModeTitle(mode);
  renderPokeChips(); // no-op outside Master; see its own guard
  restoreScroll(mode, MODE_ENTER[mode]());
}

// Home's cards ask for a mode switch through this event rather than by
// importing setMode — main.js imports dashboard.js, so a direct call would be a cycle.
document.addEventListener('tcg:set-mode', e => setMode(e.detail?.mode, e.detail?.view));

// ── BOOT ──────────────────────────────────────────────────────────────────────
// `<script type="module">` is deferred, so the DOM is parsed by the time this runs.
installStorageQuotaHandler(); // route storage-quota failures to a visible banner
initNotify(); // before anything can raise a banner, so none is missed
if (damagedLists.size) {
  recordNotice(
    'A saved checklist could not be read, so it shows as empty. A copy of the damaged text is kept. ' +
      'If you have an export file, import it.',
    'banner-error',
  );
}
initSetTotal(); // an open set's "Set total"; no request until it is clicked
initUndo(); // the bar that takes a bulk tick back
syncAlsoInUI();
initPrices(); // prices on hover; listeners only, no request until a card is pointed at
installSymbolFallback(); // before the first render, so no set symbol fails unseen
// Session restore: a #s= link overrides the per-key persisted settings. Must run
// before the first render so mode/filters/pokémon/sort/palette are already set.
const urlSession = takeSessionFromUrl();
if (acceptsSession(urlSession)) applySession(urlSession);
// A link opened in a tab that already has the app only changes the address.
window.addEventListener('hashchange', () => {
  if (/[#&]s=/.test(location.hash)) location.reload();
});
migrateCheckedOnBoot(); // one-time: upgrade any old pokemontcg.io checklist ids → TCGdex

/**
 * Second half of boot: palette, chrome, initial render.
 *
 * This used to be gated behind showFirstRunModal() for anyone with no saved Pokémon
 * list, which meant a first-time visitor could not see ANY mode until they had answered
 * a Master-Set-only question. The picker moved into MODE_ENTER.master; boot is
 * unconditional again.
 */
function finishBoot() {
  restorePalette();
  renderPokeChips();
  updateSortBtn();
  // Build the sidebar shell BEFORE applyModeUI (which shows/hides it) and before
  // buildAll (whose renderBySet fills it via setNavRebuild).
  initMenus(); // before initHScroll, which measures the rows where they end up
  initSetNav();
  initSearch();
  // After renderPokeChips: the fades are derived from
  // measured widths, so the rows have to hold their real content first. Later changes
  // (pills rebuilt, chips added, mode switched) are picked up by its own observers.
  initHScroll();
  applyModeUI(state.appMode);
  applyModeTitle(state.appMode);
  // Same dispatch setMode uses, rather than a second `if (tms) … else buildAll()`. That
  // `else` is why booting into TMS once ran a full network fetch and a 776-element DOM
  // build into a display:none container the user might never look at — and it would have
  // done exactly the same for the dashboard.
  MODE_ENTER[state.appMode]();
  // Master's document title names the tab after the Pokémon list, which changes without
  // a mode switch. savePoke fires this event, so one listener keeps the title in step
  // without renderPokeChips having to own it again.
  document.addEventListener('tcg:settings-changed', () => applyModeTitle(state.appMode));
  // Another open tab changed the ticks. The mode on screen repaints; the others do on entry.
  document.addEventListener('tcg:ticks-synced', () => {
    ({ dash: renderDashboard, master: syncMasterTicks, tms: syncBinder, set: syncSetTicks })[state.appMode]();
  });
  // Search added a Pokémon (`cards`) or a language to Master sets.
  document.addEventListener('tcg:master-changed', e => {
    const { cards } = e.detail;
    if (state.appMode === 'master') {
      if (cards) onPokemonListChanged();
      else rerenderMaster();
      return;
    }
    if (cards) clearCardCache();
    masterRendered = false; // drawn again on the next visit
  });
  // Home says when the last backup was.
  document.addEventListener('tcg:backed-up', () => {
    if (state.appMode === 'dash') renderDashboard();
  });
  // An open set's h1 is the set's NAME, which only exists once its fetch resolves.
  document.addEventListener('tcg:set-loaded', () => applyModeTitle(state.appMode));
  document.addEventListener('tcg:collapse-changed', e => {
    const btn = document.getElementById('more-collapse-all');
    if (btn) btn.textContent = collapseButtonLabel(!!e.detail?.allCollapsed);
  });
  console.info('[boot] dashboard + 3-mode shell | mode:', state.appMode, '| pokémon:', state.pokemonList.join(', '));
}

// The full Pokémon catalogue and its native names (data/species.json, from PokéAPI)
// replace the built-in lists on `state` before the first render reads them. Never
// rejects: without the file the built-in 357 stay.
let booted = false;
const speciesReady = loadSpecies().then(sp => {
  if (!sp) {
    console.info('[boot] data/species.json unavailable; using the built-in catalogue');
    return;
  }
  state.speciesCatalog = sp.catalog;
  state.nativeNames = mergeNativeNames(state.nativeNames, sp.native);
  // Late (see below): Home's "N of M" is already on screen, and redrawing it is cheap.
  if (booted && state.appMode === 'dash') renderDashboard();
});
// Boot waits for it only so long: past that, the first paint uses the built-in lists and
// the next render picks up the full ones.
const SPECIES_WAIT_MS = 1500;

// Japanese ticks move to the stable id format BEFORE the first render reads them, then
// the cached cards are brought in line with their ids. With no old-format id stored this
// resolves at once, without a request; a failure must never block the app, so boot
// finishes either way.
Promise.all([
  migrateJpIdsOnBoot()
    .catch(err => console.warn('[boot] JP id migration skipped:', err.message))
    .then(refreshJpCacheOnBoot)
    .catch(err => console.warn('[boot] JP card cache repair skipped:', err.message)),
  Promise.race([speciesReady, new Promise(r => setTimeout(r, SPECIES_WAIT_MS))]),
]).finally(() => {
  booted = true;
  finishBoot();
});

// ── GLOBAL HANDLERS (wiring manifest for inline onclick= in index.html) ───────
// Anything the markup calls inline MUST appear here or the click will throw a
// ReferenceError.
Object.assign(window, {
  setMode,
  setPalette,
  setHomeView,
  // Master Set
  clearCache,
  closePreview,
  doRefresh,
  openPokemonPicker,
  resetAll,
  selectAll,
  toggleSort,
  // My binder + print
  untickBinder,
  resetTms,
  clearTmsCache,
  closeTmsPopup,
  printSelected,
  printChecklist,
  printTmsSelected,
  printTmsChecklist,
  printSetSelected,
  printSetChecklist,
  // import/export + sessions
  exportData,
  importData,
  shareSession,
  openSharedView,
  // Sets
  selectAllSet,
  resetSet,
  // the set list
  toggleSetNav,
  // collapse (More menu)
  toggleCollapseAll,
  // per-print tracking (Settings, and the chips/tiles switch in More)
  setPrintView,
  setStandInArt,
  swapPrintView,
  // prices (Settings, the preview, and the € / $ switch in More)
  setPriceCur,
  swapPriceCur,
  // "Also in" (Settings)
  setAlsoIn,
});
