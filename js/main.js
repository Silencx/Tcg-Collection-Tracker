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

import { drawListHead } from './ui/list-head.js';
import { state, saveMode, damagedLists, msetOf, openBinder, openMset } from './state.js';
import { binderName } from './binders.js';
import * as storage from './storage.js';
import { PALETTE_KEY, DEFAULT_MODE, isValidMode } from './config.js';
import {
  buildAll,
  retryVersions,
  syncSetParts,
  clearCache,
  doRefresh,
  openMsetPicker,
  resetAll,
  selectAll,
  syncMasterTicks,
  showMasterView,
  renderStats,
  rerenderMaster,
  setCameos,
  setSamePictures,
  closeFilters,
} from './ui/masterset.js';
import { closePreview, setCardGlow, syncCardGlowUI } from './ui/preview.js';
import { closeTmsPopup } from './ui/tms.js';
import { openAdd, rerenderBinder, renderBinder, syncBinder, showBinderView, untickBinder, resetTms } from './ui/binder.js';
import { printSelected, printChecklist, printTmsSelected, printTmsChecklist, printSetSelected, printSetChecklist } from './ui/print.js';
import { installStorageQuotaHandler, tellBlocked } from './ui/banners.js';
import { installSymbolFallback } from './ui/symbol-fallback.js';
import {
  exportData,
  importData,
  shareSession,
  openSharedView,
  takeSessionFromUrl,
  tellBadLink,
  acceptsSession,
  applySession,
  migrateCheckedOnBoot,
} from './ui/io.js';
import { listKey, madeOf, msetName } from './ui/mset-model.js';
import { removeBinder, renameBinder, renderBinderShelf } from './ui/binder-shelf.js';
import { removeMset, renameMset, renderShelf } from './ui/mset-shelf.js';
import { initSetNav, toggleSetNav, setNavApplyMode } from './ui/setnav.js';
import { toggleCollapseAll } from './ui/collapse.js';
import { collapseButtonLabel } from './ui/collapse-model.js';
import { initNotify, record as recordNotice } from './ui/notify.js';
import { renderDashboard, setHomeView, syncHomeView } from './ui/dashboard.js';
import { initMenus } from './ui/menus.js';
import { initAppPage } from './ui/app-page.js';
import {
  changeSet,
  openSetInfo,
  renderSetMode,
  selectAllSet,
  resetSet,
  openSetName,
  setGallery,
  syncSetTicks,
  showSetView,
} from './ui/setmode.js';
import { setPrintView, setStandInArt, syncPrintViewUI } from './ui/printview.js';
import { initPrices, setPriceCur, setPriceKind } from './ui/prices.js';
import { setAlsoIn, syncAlsoInUI } from './ui/also-in.js';
import { setPokeNames, syncPokeNamesUI } from './ui/poke-names.js';
import { initSearch } from './ui/search.js';
import { forgetUndo, initUndo } from './ui/undo.js';
import { PALETTES, paletteOf, readPalette } from './ui/palette-model.js';
import { initSetup, setupAgain } from './ui/setup.js';
import { initOffline } from './ui/offline.js';
import { initInstall } from './ui/install.js';
import { migrateJpIdsOnBoot, refreshJpCacheOnBoot } from './ui/jp-migrate.js';
import { loadSpecies } from './api/species.js';
import { mergeNativeNames } from './api/species-model.js';

// ── COLOUR PALETTE ────────────────────────────────────────────────────────────
// What a theme is: ui/palette-model.js. tests/palette-manifest.test.mjs asserts that it, the
// css and the choices in Settings agree.
let palette = readPalette('');

function setPalette(cls) {
  applyPaletteClass(cls);
  storage.set(PALETTE_KEY, cls); // writing (even '') opts out of the OS default
}

/** Inline-onclick targets (Settings). Each leaves the other choice as it is. */
const setDark = dark => setPalette(paletteOf(palette.colour, dark));
const setColour = colour => setPalette(paletteOf(colour, palette.dark));

/** '' (Forest) or 'palette-dark', per the OS setting. Used only when nothing is stored. */
function systemPalette() {
  if (typeof matchMedia !== 'function') return '';
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'palette-dark' : '';
}

function applyPaletteClass(cls) {
  document.body.classList.remove(...PALETTES);
  if (cls) document.body.classList.add(cls);
  palette = readPalette(cls);
  window.colourBars(); // index.html
  const mark = (selector, isOn) =>
    document.querySelectorAll(selector).forEach(b => {
      b.classList.toggle('active', isOn(b));
      b.setAttribute('aria-pressed', String(isOn(b)));
    });
  mark('[data-shade]', b => (b.dataset.shade === 'dark') === palette.dark);
  mark('[data-colour]', b => b.dataset.colour === palette.colour);
}

/**
 * Restore the saved palette on load, falling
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
  'ms-shelf': 'block',
  'bd-shelf': 'block',
  dyn: '',
  'ms-price': '',
  // The row under the tabs, and above an open list.
  'tms-filter-bar': '',
  'set-bar': '',
  'dash-bar': '',
  stats: '',
  'ms-view': '',
  'set-view': '',
  'tms-view': '',
  'ms-filter': '',
  'set-filter': '',
  'tms-filter': '',
  // What is in More.
  'print-master': '',
  'print-tms': '',
  'print-set': '',
  'more-master': '',
  'more-master-end': '',
  'more-set-parts': '',
  'more-set': '',
  'more-tms': '',
  'more-tms-end': '',
  // In Settings.
  'btn-refresh': '',
};

/** Which of the above each mode shows. Anything not listed is hidden. */
const MODE_VISIBLE = {
  dash: ['dash', 'dash-bar'],
  // Master sets and binders with all of them on the page, and with one open.
  shelf: ['ms-shelf'],
  binders: ['bd-shelf'],
  master: ['ms-view', 'ms-filter', 'ms-price', 'dyn', 'print-master', 'more-master', 'more-master-end', 'btn-refresh'],
  tms: ['tms-filter-bar', 'stats', 'tms-view', 'tms-filter', 'tms-app', 'print-tms', 'more-tms', 'more-tms-end'],
  set: ['set-bar', 'set-view', 'set-filter', 'set-app', 'print-set', 'more-set-parts', 'more-set'],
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
    h1: () => (state.msOpen ? `Master set: ${openMsetName()}` : 'Master sets'),
    doc: () => (state.msOpen ? `${openMsetName()} — Master set` : 'Master sets — Pokémon TCG'),
  },
  tms: {
    h1: () => (state.bdOpen ? binderName(state.bdId) : 'My binders'),
    doc: () => (state.bdOpen ? `${binderName(state.bdId)} — Binder` : 'My binders — Pokémon TCG'),
  },
  set: { h1: () => openSetName() || 'Sets', doc: () => (openSetName() ? `${openSetName()} — Set Checklist` : 'Sets — Pokémon TCG') },
};

function openMsetName() {
  const set = msetOf(state.msId);
  const made = madeOf(set);
  return set.name && made ? `${set.name} (${made})` : msetName(set);
}

/** Cosmetic half of mode switching: which chrome and which render container are shown. */
function applyModeUI(mode) {
  const page = mode === 'master' && !state.msOpen ? 'shelf' : mode === 'tms' && !state.bdOpen ? 'binders' : mode;
  const visible = MODE_VISIBLE[page] || MODE_VISIBLE[DEFAULT_MODE];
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
  document.body.classList.toggle('ms-open', page === 'master');
  document.body.classList.toggle('on-shelf', page !== mode); // it has no controls of its own
  if (page !== 'tms') document.body.classList.remove('binder-open', 'binder-adding');
  setNavApplyMode(page);
}

/** What More is about: the open set or binder. */
const MORE_TITLE = { master: () => msetName(msetOf(state.msId)), tms: () => binderName(state.bdId), set: () => openSetName() || 'Set' };

// Above an open list: its name, and the way back to all of them.
const LIST_HEAD = {
  master() {
    const set = msetOf(state.msId);
    return { back: 'Master sets', name: msetName(set), note: set.name && madeOf(set) };
  },
  tms: () => ({ back: 'My binders', name: binderName(state.bdId) }),
  set: () => ({ back: 'Sets', name: openSetName() || '', ...openSetInfo() }),
};

/** Inline-onclick target: from the open list back to all of them. */
const closeList = () => ({ master: closeMset, tms: closeBinder, set: changeSet })[state.appMode]?.();

let pageNow = null;

/** The undo bar belongs to the page it came up on: it goes when another page or list opens. */
function leaveUndo(mode) {
  const page = `${mode}:${openedSet(mode) || ''}`;
  if (pageNow !== null && page !== pageNow) forgetUndo();
  pageNow = page;
}

/** Runs on every change of page or open list, whichever way it came about. */
function applyModeTitle(mode) {
  leaveUndo(mode);
  const t = MODE_TITLE[mode] || MODE_TITLE[DEFAULT_MODE];
  const h = document.getElementById('page-title');
  if (h) h.textContent = t.h1();
  document.title = t.doc();
  document.getElementById('more-title').textContent = MORE_TITLE[mode]?.() ?? 'More';
  drawListHead(openedSet(mode) ? LIST_HEAD[mode]() : null);
}

// The Master set whose cards are on the page, and what it was made of then. applyModeUI only
// toggles `display`, so the rendered grid stays in the DOM and is not rebuilt on every visit.
let drawn = null; // {id, key}
const isDrawn = () => drawn?.id === state.msId && drawn.key === listKey(msetOf(state.msId));

/**
 * The render half, one entry per mode. This was an unguarded `else` meaning Master,
 * so ANY unrecognised mode fired a full buildAll() — a network fetch and a 776-tile
 * DOM build — for a view that was not even on screen.
 */
const MODE_ENTER = {
  // Cheap, and it reads state.checked, which changes while you are away in Master mode.
  // So it re-renders on every entry rather than caching like the two below.
  dash: () => renderDashboard(),
  master: () => enterMaster(),
  tms: () => (state.bdOpen ? renderBinder() : renderBinderShelf()),
  // Async and NOT awaited: it fetches, and setMode is called from an inline onclick.
  // It paints its own loading state and its own failure state, so there is nothing
  // useful for a caller to wait on. Idempotent, so a re-entry is safe.
  set: () => renderSetMode(),
};

/** Draw Master sets as it is now: the page with all sets, or the open one. */
function enterMaster() {
  if (!state.msOpen) {
    renderShelf();
    return;
  }
  syncSetParts();
  if (isDrawn()) {
    syncMasterTicks(); // another tab may have ticked while this mode was away
    retryVersions();
    return;
  }
  drawn = { id: state.msId, key: listKey(msetOf(state.msId)) };
  buildAll();
}

/** The page changed between all sets and one of them, without leaving Master sets. */
function turnMaster() {
  applyModeUI('master');
  applyModeTitle('master');
  enterMaster();
  window.scrollTo(0, 0);
}

/** @param {string} id @param {string} [view] 'missing' and so on; another set than last time opens on all its cards */
function openMsetPage(id, view) {
  const other = id !== state.msId;
  openMset(id);
  state.msOpen = true;
  if (other || view) showMasterView(view || 'all');
  if (state.appMode === 'master') turnMaster();
  else setMode('master');
}

/** Inline-onclick target: back to the page with all sets. */
function closeMset() {
  state.msOpen = false;
  turnMaster();
  document.querySelector('#ms-shelf button')?.focus({ preventScroll: true });
}

/** A set was made, changed or deleted: here, from search, or in another tab. */
function onMsetsChanged({ id, what }) {
  // Its languages and order are no part of listKey: draw it again on the next visit.
  if ((what === 'langs' || what === 'order') && id === state.msId && state.appMode !== 'master') drawn = null;
  if (state.appMode === 'dash') renderDashboard();
  if (state.appMode !== 'master') return;
  const showsOpen = !document.body.classList.contains('on-shelf');
  if (showsOpen !== state.msOpen)
    turnMaster(); // the open one was deleted
  else if (!state.msOpen) renderShelf();
  else if (id === state.msId) {
    syncSetParts();
    if (!isDrawn()) enterMaster();
    else if (what === 'name') renderStats();
    else rerenderMaster();
  }
}

// The same three for binders.
function turnBinders() {
  applyModeUI('tms');
  applyModeTitle('tms');
  MODE_ENTER.tms();
  window.scrollTo(0, 0);
}

/** @param {string} id @param {string} [view] as openMsetPage */
function openBinderPage(id, view) {
  const other = id !== state.bdId;
  openBinder(id);
  state.bdOpen = true;
  if (other || view) showBinderView(view || 'all');
  if (state.appMode === 'tms') turnBinders();
  else setMode('tms');
}

function closeBinder() {
  state.bdOpen = false;
  turnBinders();
  document.querySelector('#bd-shelf button')?.focus({ preventScroll: true });
}

function onBindersChanged({ id }) {
  if (state.appMode === 'dash') renderDashboard();
  if (state.appMode !== 'tms') return;
  const showsOpen = !document.body.classList.contains('on-shelf');
  if (showsOpen !== state.bdOpen) {
    closeTmsPopup(); // the open one was deleted
    turnBinders();
  } else if (!state.bdOpen) renderBinderShelf();
  else if (id === state.bdId) rerenderBinder(); // its name
}

// Where each mode was scrolled to. The page is one scroller, so without this Home opened
// halfway down after a look at Master set, and Master set lost its place.
const scrolled = {}; // mode → {y, set}
const openedSet = mode =>
  (mode === 'set' && state.ssTarget) || (mode === 'master' && state.msOpen && state.msId) || (mode === 'tms' && state.bdOpen && state.bdId);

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
  restoreScroll(mode, MODE_ENTER[mode]());
}

// Home's cards ask for a mode switch through this event rather than by
// importing setMode — main.js imports dashboard.js, so a direct call would be a cycle.
document.addEventListener('tcg:set-mode', e => setMode(e.detail?.mode, e.detail?.view));
document.addEventListener('tcg:open-mset', e => openMsetPage(e.detail.id, e.detail.view));
document.addEventListener('tcg:close-mset', closeMset);
document.addEventListener('tcg:open-binder', e => openBinderPage(e.detail.id, e.detail.view));
document.addEventListener('tcg:close-binder', closeBinder);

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
initUndo(); // the bar that takes a bulk tick back
initInstall(); // the Install app line in Settings
initOffline(); // saves the app on the device once the page has loaded
syncAlsoInUI();
syncPokeNamesUI();
syncCardGlowUI();
initPrices(); // prices on hover; listeners only, no request until a card is pointed at
installSymbolFallback(); // before the first render, so no set symbol fails unseen
// Session restore: a #s= link overrides the per-key persisted settings. Must run
// before the first render so mode/filters/pokémon/sort/palette are already set.
const urlSession = takeSessionFromUrl();
if (urlSession) restorePalette(); // it may ask first, and that window has your colours
if (await acceptsSession(urlSession)) applySession(urlSession);
// A link opened in a tab that already has the app only changes the address.
window.addEventListener('hashchange', () => {
  if (/[#&]s=/.test(location.hash)) location.reload();
});
migrateCheckedOnBoot(); // one-time: upgrade any old pokemontcg.io checklist ids → TCGdex

/** Second half of boot: palette, chrome, initial render. */
function finishBoot() {
  restorePalette();
  syncSetParts();
  // Build the sidebar shell BEFORE applyModeUI (which shows/hides it) and before
  // buildAll (whose renderBySet fills it via setNavRebuild).
  syncPrintViewUI();
  syncHomeView();
  initAppPage();
  initMenus();
  initSetNav();
  initSearch();
  applyModeUI(state.appMode);
  applyModeTitle(state.appMode);
  // Same dispatch setMode uses, rather than a second `if (tms) … else buildAll()`. That
  // `else` is why booting into TMS once ran a full network fetch and a 776-element DOM
  // build into a display:none container the user might never look at — and it would have
  // done exactly the same for the dashboard.
  MODE_ENTER[state.appMode]();
  document.body.classList.remove('booting');
  // Master's document title names the tab after the open set, which changes without
  // a mode switch. Every change of it fires this event, so one listener keeps the title in step
  // without the pages having to own it.
  document.addEventListener('tcg:settings-changed', () => applyModeTitle(state.appMode));
  // Another open tab changed the ticks. The mode on screen repaints; the others do on entry.
  document.addEventListener('tcg:ticks-synced', () => {
    const master = state.msOpen ? syncMasterTicks : renderShelf;
    const tms = state.bdOpen ? syncBinder : renderBinderShelf;
    ({ dash: renderDashboard, master, tms, set: syncSetTicks })[state.appMode]();
  });
  document.addEventListener('tcg:msets-changed', e => onMsetsChanged(e.detail));
  document.addEventListener('tcg:binders-changed', e => onBindersChanged(e.detail));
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
  if (storage.isBlocked()) tellBlocked();
  else if (!urlSession) initSetup(); // for someone new
  if (urlSession === false) tellBadLink();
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
  setColour,
  setDark,
  setHomeView,
  setupAgain,
  // Master Set
  clearCache,
  closePreview,
  setCardGlow,
  doRefresh,
  closeList,
  openMsetPicker,
  renameMset,
  removeMset,
  resetAll,
  selectAll,
  // My binder + print
  addToBinder: openAdd,
  untickBinder,
  renameBinder,
  removeBinder,
  resetTms,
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
  // in Filters
  closeFilters,
  toggleCollapseAll,
  // per-print tracking (Settings)
  setPrintView,
  setStandInArt,
  // the language of the Pokémon search (Settings)
  setPokeNames,
  // prices (Settings and the preview)
  setPriceCur,
  setPriceKind,
  // "Also in" (Settings)
  setAlsoIn,
  setCameos,
  setSamePictures,
  setGallery,
});
