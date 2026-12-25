// =============================================================================
// ui/setmode.js — single-set mode: complete one expansion, start to finish.
//
// SEPARATE CHECKLIST, deliberately (state.ssChecked / tcgSetChk_v1). The same physical
// card can be ticked independently here and in Master Set, and nothing reconciles them.
// That is the accepted cost of the decision: the two modes answer different questions
// ("every printing of my Pokémon" vs "this whole expansion"), and the id formats are
// identical (`EN_base1-4`), so merging them later is cheap. Un-merging would not be.
//
// The grid is laid out here: Master set's is organised by era, set and Pokémon, and a
// single set needs none of that. A tile itself is the same in every mode (tile.js).
//
// NO LANGUAGE FILTER. The language is chosen in the PICKER, before the set, so the open
// set has exactly one and the grid renders one tile per card — not one per card per
// language. This mode therefore owns no `.filter-pill` at all, which is also why
// tests/pill-scope.test.mjs has nothing to say about it.
// =============================================================================

import { state, saveSetChk, saveSsPrints, saveSetTarget, saveSetPicker } from '../state.js';
import { LANGUAGES } from '../config.js';
import { router } from '../api/router.js';
import { hostedEnKey, listedImageBase, standInBase } from '../api/card-image-model.js';
import { loadImageIndex, localImage } from '../api/local-images.js';
import { loadOverrides } from '../api/overrides.js';
import { mkTile, mkArt, syncTile, tickTiles, tilesOfCard, onTiles } from './tile.js';
import { openPreview } from './preview.js';
import { expansionCard } from './dashboard.js';
import { imgMeta } from '../api/img-cache.js';
import { el, confirmUntick, labelSelectAll } from './dom.js';
import {
  setTally,
  progressLine,
  setDisplayName,
  setSize,
  buildSetList,
  matchesSetQuery,
  groupSetsBySeries,
  belongsToSet,
  pickerLanguages,
  copiedNote,
} from './setmode-model.js';
import { formatSetDate } from './dashboard-model.js';
import {
  printsOf,
  tracksPrints,
  printId,
  applyPrint,
  applyCard,
  clearPrintsOf,
  printTotals,
  writeTicks,
  expandMeta,
  checklistRows,
} from './prints-model.js';
import { setTotalTarget, syncSetTotal } from './set-total.js';
import { bulkTicks } from './undo.js';
import { createTickView } from './tick-view.js';

// Cards for the currently-open set, so a print-view change repaints without refetching.
let openSet = null; // { id, name, releaseDate, symbol, serie, count, lang }
let openCards = []; // the provider's card array
let pickerMeta = null; // data/sets.json, loaded once
let pickerCopied = {}; // language code → sets whose card list is a copy (router.copiedSets)
let pickerExtra = new Map(); // listKey → how many cards data/overrides.json adds to that set
const seenLists = new Map(); // listKey → local ids, for the sets opened since the page loaded
const listKey = (lang, setId) => `${lang} ${setId}`;
let pickerRows = []; // buildSetList output for rowsCacheKey
let rowsCacheKey = null; // the language pickerRows was built for
let pickerQuery = '';
// Per-print tracking: checklist card id → its prints, for the open set's cards that have
// two or more. Rebuilt by paintSet; read by the tiles, the stats and the print sheet.
const openPrints = new Map();

let openNote = null; // copiedNote for the open set, or null when the list is its own

const app = () => document.getElementById('set-app');

// ── SET PICKER ────────────────────────────────────────────────────────────────

/** The whole snapshot, memoised — the picker reads five of its maps, not just rows. */
async function loadPickerMeta() {
  if (pickerMeta) return pickerMeta;
  // Snapshot-first, like every other read — data/sets.json covers every set, so the
  // picker normally costs no network at all.
  const [meta, copied, overrides] = await Promise.all([
    router.getSetMeta({ setIds: [] }),
    router.copiedSets().catch(() => ({})),
    loadOverrides(),
  ]);
  [pickerMeta, pickerCopied, pickerExtra] = [meta, copied, new Map()];
  for (const o of overrides) {
    const k = listKey(o.lang, o.set);
    pickerExtra.set(k, (pickerExtra.get(k) || 0) + 1);
  }
  // Cache the denominators on state so the header can show one before the set loads.
  state.ssCardCounts = pickerMeta.counts || {};
  return pickerMeta;
}

/** Rows for the current language, memoised until it changes. */
function currentRows() {
  const key = state.ssPickerLang;
  if (rowsCacheKey !== key) {
    pickerRows = buildSetList(pickerMeta || {}, { lang: key, copied: pickerCopied });
    rowsCacheKey = key;
  }
  return pickerRows;
}

function renderPicker(root) {
  root.textContent = '';
  const head = el('div', 'set-picker-head');
  head.appendChild(el('h2', 'set-picker-title', 'Pick a set to complete'));

  // The search / language / sort row goes in the STICKY bar, not the page body: this
  // mode's one context bar (see the ONE CONTEXT BAR note in index.html), and it keeps
  // the controls reachable while you scroll 200 sets.
  const bar = document.getElementById('set-bar') || el('div', 'set-picker-bar');
  bar.textContent = '';
  bar.classList.add('set-picker-bar');
  const search = el('input', 'set-picker-search');
  search.type = 'search';
  search.placeholder = 'Search by name or set id (e.g. sv05)…';
  search.setAttribute('aria-label', 'Search sets');
  search.value = pickerQuery;

  // Language. Sets exist in different languages in different numbers — 218 English
  // against 70 Indonesian — and the three Asian namespaces are entirely different sets,
  // not translations, so this genuinely changes WHICH sets are listed, not just how
  // they are labelled. The count is in the option text for exactly that reason.
  const langSel = el('select', 'set-picker-lang');
  langSel.setAttribute('aria-label', 'Set language');
  for (const l of pickerLanguages(pickerMeta || {})) {
    const opt = el('option', null, `${l.badge} · ${l.label} (${l.count})`);
    opt.value = l.code;
    if (l.code === state.ssPickerLang) opt.selected = true;
    langSel.appendChild(opt);
  }

  const sortBtn = el('button', 'set-picker-sort');
  sortBtn.type = 'button';
  const paintSort = () => {
    sortBtn.textContent = state.ssPickerAsc ? '↑ Oldest first' : '↓ Newest first';
    sortBtn.title = 'Flip the release-date order';
  };
  paintSort();

  const list = el('div', 'set-picker-list');
  // addEventListener, not inline onclick=: these three are the picker's own chrome, so
  // keeping them here means index.html and main.js's window manifest need no entry.
  search.addEventListener('input', e => {
    pickerQuery = e.target.value;
    paintPickerList(list);
  });
  langSel.addEventListener('change', e => {
    state.ssPickerLang = e.target.value;
    saveSetPicker();
    paintPickerList(list);
  });
  sortBtn.addEventListener('click', () => {
    state.ssPickerAsc = !state.ssPickerAsc;
    saveSetPicker();
    paintSort();
    paintPickerList(list);
  });

  bar.append(search, langSel, sortBtn);
  root.append(head, list);
  paintPickerList(list);
}

/**
 * The open set's sticky bar: which set you are looking at.
 *
 * #set-bar is shown in BOTH of this mode's states — picker controls while choosing, set
 * identity once chosen — because hiding it for one of them made .sticky-top 34px shorter
 * with a set open than in the picker, and the whole page stepped up and down every time
 * you opened a set or backed out of one.
 *
 * Its content is the set header that used to be the first thing INSIDE the grid
 * (symbol · name · release date · size), so this is a move, not a duplicate: the grid now
 * starts at the top of the page and the set's identity stays on screen while you scroll
 * 200 cards. Progress lives at the bottom, in #set-status-bar.
 */
function renderSetBar() {
  const bar = document.getElementById('set-bar');
  if (!bar) return;
  bar.textContent = '';
  bar.classList.remove('set-picker-bar');
  bar.classList.add('set-open-bar');
  if (openSet?.symbol) {
    const sym = el('img', 'set-bar-sym');
    sym.src = openSet.symbol;
    sym.alt = '';
    sym.onerror = () => sym.remove();
    bar.appendChild(sym);
  }
  bar.appendChild(el('span', 'set-bar-name', openSet?.name || state.ssTarget || ''));
  if (openSet?.releaseDate) {
    bar.appendChild(el('span', 'set-bar-date', formatSetDate(openSet.releaseDate)));
  }
  const { total } = openTally();
  if (total) bar.appendChild(el('span', 'set-bar-date', `${total} cards`));
  bar.append(tickView.el);
}

/** The open set's progress, in its own language. */
const openTally = () =>
  setTally(
    state.ssChecked,
    state.ssTarget,
    openBadge(),
    setSize(openSet?.count || state.ssCardCounts[state.ssTarget]),
    openCards.map(c => String(c.localId)),
  );

/**
 * The open set's status bar, docked to the bottom of the viewport (index.html explains
 * why it is not a third strip under the header). Static markup — only the name and the
 * one-time click wiring are set here; renderSetStats owns the numbers.
 */
function showStatusBar() {
  const bar = document.getElementById('set-status-bar');
  if (!bar) return;
  // style.display, not [hidden], because applyModeUI drives this element the same way it
  // drives every other panel — a `hidden` attribute would be silently outranked by the
  // inline display it sets on a mode switch.
  bar.style.display = 'block';
  const name = document.getElementById('set-status-name');
  if (name) name.textContent = openSet?.name || state.ssTarget || '';
  const back = document.getElementById('set-status-back');
  // Once, not on every paintSet: the element is in index.html and survives every render,
  // so re-adding would stack a listener per repaint.
  if (back && !back.dataset.wired) {
    back.dataset.wired = '1';
    back.addEventListener('click', changeSet);
  }
}

function hideStatusBar() {
  const bar = document.getElementById('set-status-bar');
  if (bar) bar.style.display = 'none';
  setTotalTarget(null);
}

function paintPickerList(list) {
  list.textContent = '';
  const rows = currentRows().filter(r => matchesSetQuery(r, pickerQuery));
  if (!rows.length) {
    list.appendChild(el('p', 'set-picker-empty', 'No sets match that search.'));
    return;
  }
  const seriesList = pickerMeta?.series?.[state.ssPickerLang] || [];
  for (const group of groupSetsBySeries(rows, seriesList, { asc: state.ssPickerAsc })) {
    const h = el('div', 'set-picker-series');
    h.append(
      el('span', 'set-picker-series-name', group.name),
      el('span', 'set-picker-series-count', `${group.rows.length} ${group.rows.length === 1 ? 'set' : 'sets'}`),
    );
    list.appendChild(h);
    const grid = el('div', 'dash-exp-grid');
    for (const row of group.rows) grid.appendChild(pickerCard(row));
    list.appendChild(grid);
  }
}

/** One set, in the same card shape the dashboard's Expansions section uses. */
function pickerCard(row) {
  // Progress against the SEPARATE single-set checklist, so a set you have already
  // started is obvious in the list — and scoped to the language being browsed, because
  // that is the language you would be completing it in.
  const badge = (LANGUAGES.find(l => l.code === state.ssPickerLang) || {}).badge || null;
  // The list itself is only known for a set you opened; the count and the cards we add to
  // it stand in for the rest.
  const key = listKey(state.ssPickerLang, row.id);
  const prog = setTally(state.ssChecked, row.id, badge, setSize(row.count, pickerExtra.get(key)), seenLists.get(key));
  const card = expansionCard(
    { id: row.id, name: row.name, date: row.date, symbol: row.symbol, logo: row.logo, owned: prog.cards, total: prog.total, pct: prog.pct },
    { onPick: chooseSet, inert: row.empty },
  );
  if (row.empty) {
    // Says WHY it cannot be opened. TCGdex lists the set but ships no card list for it
    // in this language — 80 of Italian's 190 sets, 43 of Thai's 72.
    card.title = `${row.name} — no card list published in this language yet`;
  } else if (row.copied) {
    card.title += ' — card list copied from another language';
  }
  return card;
}

function forgetSet() {
  openSet = null;
  openCards = [];
}

/** Pick a set: persist the choice and render it. */
export function chooseSet(setId) {
  // Clear the previous set BEFORE persisting, for the reason spelled out in changeSet.
  if (setId !== state.ssTarget) forgetSet();
  if (!state.ssTarget) listY = window.scrollY;
  state.ssTarget = setId || null;
  saveSetTarget();
  renderSetMode();
  window.scrollTo(0, 0);
}
let listY = 0; // where the set list was when a set was chosen from it

/** Inline-onclick target (published on window by main.js): back to the picker. */
export function changeSet() {
  // ORDER IS LOAD-BEARING: saveSetTarget fires 'tcg:settings-changed', which main.js
  // uses to re-apply the page title — and the title for this mode is openSetName().
  // Clearing openSet after that call left the h1 reading the set you had just left.
  forgetSet();
  state.ssTarget = null;
  saveSetTarget();
  renderSetMode().then(() => {
    if (state.appMode === 'set' && !state.ssTarget) window.scrollTo(0, listY);
  });
}

// ── THE SET ITSELF ────────────────────────────────────────────────────────────

/**
 * Asset base for one card of the open set, or null when it has no scan.
 *
 * The set listing already says which cards have one: TCGdex gives a card an `image`
 * base exactly when the CDN holds its scan (api/card-image-model.js), and the provider
 * passes it through or leaves null. That base is also the only correct path. It carries
 * TCGdex's own language folder (zh-tw for TW, where this app's code is zh-Hant) and the
 * set's real serie. So a card with no scan gets the placeholder and costs no request:
 * about two thirds of TW, TH and ID cards, and whole sets such as German base1.
 */
function assetBaseFor(card) {
  return listedImageBase(card?.image);
}

/**
 * What to show for a card, best first: its own scan, else the same card's in another
 * language (unless that is switched off), then the English scan we host. Empty when there
 * is none, so nothing is requested.
 */
function sourcesFor(card, code) {
  const base = assetBaseFor(card) || (state.standInArt ? standInBase(code, openSet?.serie?.id, openSet?.id, card.localId) : null);
  const enKey = hostedEnKey(code, openSet?.id || state.ssTarget, card.localId, state.standInArt);
  return {
    lo: [base && `${base}/low.webp`, enKey && localImage(enKey, 'low')].filter(Boolean),
    hi: [base && `${base}/high.webp`, enKey && localImage(enKey, 'high')].filter(Boolean),
  };
}

/**
 * Print/preview metadata for one card in one language.
 *
 * ONE builder for both consumers. The preview modal and the print sheet want the same
 * object (masterset.js documents the shape), and building it in two places is how they
 * drift — this mode keeps no state._meta index to read it back from, deliberately:
 * buildAll clears that map and refills it with Master Set's cards, so an id present in
 * both modes would race.
 */
function cardMeta(card, def) {
  const { lo, hi } = sourcesFor(card, def.code);
  return {
    name: { en: card.name, native: (state.nativeNames[def.badge] || {})[card.species || card.name] || null },
    setName: openSet?.name || state.ssTarget,
    num: `#${card.localId}`,
    lang: def.badge,
    langColor: def.color,
    symSrc: openSet?.symbol || null,
    ...imgMeta(lo, hi),
  };
}

const keysFor = cardId => (openPrints.get(cardId) || []).map(p => p.key);

/** This mode's ticks, for tile.js. */
const book = {
  get cards() {
    return state.ssChecked;
  },
  get prints() {
    return state.ssPrints;
  },
  keysOf: keysFor,
  on: 'done',
};

/** One tile for a card, or in the tiles view for one `print` of it. */
function cardTile(card, def, print = null) {
  const cardId = `${def.badge}_${card.id}`;
  const meta = cardMeta(card, def);
  const shown = {
    cardId,
    name: card.name,
    native: meta.name.native,
    setName: meta.setName,
    localId: card.localId,
    badge: def.badge,
    color: def.color,
    symSrc: meta.symSrc,
  };
  const tile = mkTile({
    ...shown,
    art: mkArt(shown, meta.imgSources),
    print,
    chips: !print && state.printView === 'chips' ? openPrints.get(cardId) : null,
    variants: card.variants,
    note: card.via ? openNote?.card || 'Copied from another set' : null,
  });
  syncTile(tile, book);
  tickView.place(tile);
  return tile;
}

/** Change one card's ticks through `mutate`, then repaint, save and recount. */
function changeCard(tile, mutate) {
  mutate();
  tilesOfCard(tile).forEach(t => syncTile(t, book));
  tickView.touched();
  saveTicks();
  renderSetStats();
}

function saveTicks() {
  saveSsPrints();
  saveSetChk();
}

const tiles = (only = '') => [...(app()?.querySelectorAll(`.card[data-id]${only}`) || [])];
const shownTiles = () => tiles(':not(.tile-out)');

// All / Missing / Owned. Another set starts at All again (renderSetMode).
const tickView = createTickView(book, () => {
  tiles().forEach(tickView.place);
  syncEmptyView();
  renderSetStats();
});

/** Say why the grid is empty when the view leaves nothing. */
function syncEmptyView() {
  document.getElementById('set-empty')?.remove();
  if (!openCards.length || shownTiles().length) return;
  const note = el(
    'p',
    'empty-note',
    tickView.view === 'owned' ? 'You have no card of this set yet.' : 'Nothing is missing: you have every card.',
  );
  note.id = 'set-empty';
  app().append(note);
}

function installTiles(root) {
  if (root.dataset.delegated) return;
  root.dataset.delegated = '1';
  onTiles(root, '.card[data-id]', {
    book,
    toggle: (tile, cardId, key) =>
      changeCard(tile, () =>
        key
          ? applyPrint(state.ssChecked, state.ssPrints, cardId, key, !state.ssPrints.has(printId(cardId, key)), keysFor(cardId))
          : applyCard(state.ssChecked, state.ssPrints, cardId, !state.ssChecked.has(cardId)),
      ),
    restore: (tile, cardId, ticks) => changeCard(tile, () => writeTicks(state.ssChecked, state.ssPrints, cardId, ticks)),
    preview(cardId, print) {
      const def = openLanguage();
      const card = openCards.find(c => `${def.badge}_${c.id}` === cardId);
      if (card) openPreview(cardMeta(card, def), { cardId, ownSet: true, print });
    },
  });
}

/**
 * The open set's "P / Q prints" and its print-sheet size, in its own language.
 * Q counts every card (min one print each); P the prints ticked; `slots` is one per
 * ticked print plus one per owned card with no print recorded — what Print selected prints.
 */
function setPrintStats(badge) {
  let total = 0,
    done = 0,
    slots = 0;
  for (const card of openCards) {
    const id = `${badge}_${card.id}`;
    const keys = keysFor(id);
    const [t, d] = printTotals(state.ssChecked, state.ssPrints, id, keys);
    total += t;
    done += d;
    if (state.ssChecked.has(id)) slots += tracksPrints(keys) ? Math.max(1, d) : 1;
  }
  return { total, done, slots };
}

/** The one place that recomputes the header numbers, from the checklist. */
function renderSetStats() {
  const badge = openBadge();
  const prog = openTally();

  const pr = state.printView !== 'off' && openSet?.id === state.ssTarget ? setPrintStats(badge) : null;
  const stats = document.getElementById('stats');
  if (stats) {
    stats.textContent = prog.total ? `${prog.cards} / ${prog.total}` : `${prog.cards}`;
    stats.appendChild(el('span', 'stats-word', ' cards'));
    if (pr) stats.appendChild(el('span', 'stats-prints', ` · ${pr.done} / ${pr.total} prints`));
  }

  const bar = document.getElementById('set-progress-fill');
  if (bar) bar.style.width = `${prog.pct ?? 0}%`;
  const label = document.getElementById('set-progress-label');
  if (label) {
    const lang = (LANGUAGES.find(l => l.badge === badge) || {}).label || badge;
    label.textContent = progressLine(prog, lang, pr ? `${pr.done} of ${pr.total} prints` : '');
  }
  const pb = document.getElementById('btn-set-print-sel');
  if (pb) pb.textContent = `Print selected (${pr ? pr.slots : prog.cards})`;
  const shown = shownTiles();
  labelSelectAll(
    'btn-select-set',
    shown.length > 0 && shown.every(t => t.classList.contains('done')),
    tickView.view === 'all' ? 'all' : 'shown',
  );
  syncSetTotal();
}

// NO IN-PAGE SET HEADER, DELIBERATELY. The symbol/name/date block that used to open the
// grid is now the contents of the sticky #set-bar (renderSetBar), so it stays on screen
// for all 200 cards instead of scrolling away after the first row.

// ── NO LANGUAGE FILTER HERE, DELIBERATELY ─────────────────────────────────────
//
// This mode used to carry a copy of Master Set's twelve language pills. That was
// incoherent: you choose the language in the PICKER, before choosing the set, so the set
// you are looking at already has exactly one. Offering to "add German" to a set you
// opened from the English list asked the same question twice and answered it differently.
//
// So the grid renders one tile per card in the set's own language, and completion is
// scoped to that language — "Temporal Forces in German" is its own goal, with its own
// progress, against the same 162-card denominator.

/** The open set's own language: the badge its cards are ticked under, and its name. */
function openLanguage() {
  const code = openSet?.lang || setLanguage(state.ssTarget);
  return LANGUAGES.find(l => l.code === code) || LANGUAGES[0];
}
const openBadge = () => openLanguage().badge;

/** Inline-onclick target: tick every tile you see (or untick them all if already done). */
export function selectAllSet() {
  const shown = shownTiles();
  if (!shown.length) return;
  // .done is the tile's own unit — its card, or in the tiles view its print.
  const allDone = shown.every(t => t.classList.contains('done'));
  if (allDone && !confirmUntick(shown.length)) return;
  bulkTicks(book, openSetName(), saveTicks, () => tickTiles(shown, !allDone, book));
  shown.forEach(t => syncTile(t, book));
  tickView.touched();
  renderSetStats();
}

/**
 * Repaint the ticks after an undo, a clear or another tab changed them: the open set's, or
 * the progress on the set list.
 */
export function syncSetTicks() {
  if (!state.ssTarget) {
    const list = app()?.querySelector('.set-picker-list');
    if (list) paintPickerList(list);
    return;
  }
  if (!openCards.length) return;
  const all = tiles();
  all.forEach(t => syncTile(t, book));
  if (tickView.view !== 'all') tickView.reveal(all);
  syncEmptyView();
  renderSetStats();
}

/** Inline-onclick target: clear THIS set's ticks in ITS language, nothing else. */
export function resetSet() {
  if (!state.ssTarget) return;
  const { badge, label } = openLanguage();
  if (!confirm(`Clear every ${label} tick in ${openSetName()}? You can undo this until you reload the page.`)) return;
  const mine = cardId => belongsToSet(cardId, state.ssTarget, badge);
  bulkTicks(book, openSetName(), saveTicks, () => {
    for (const id of [...state.ssChecked]) if (mine(id)) state.ssChecked.delete(id);
    clearPrintsOf(state.ssPrints, mine);
  });
  syncSetTicks();
}

// ── RENDER ────────────────────────────────────────────────────────────────────

/**
 * The language to FETCH a set in.
 *
 * The picker's language FIRST, but only when the set exists there — that is the set you
 * were actually looking at. The Chinese, Thai and Indonesian releases overlap heavily
 * (S12a is published in all three), so falling straight through to LANGUAGES order
 * handed you the Traditional Chinese set after you clicked a Thai-named card.
 *
 * Then English, then whichever language does own it. The last two steps are what stop
 * browsing in Thai from trying /th/sets/sv05, which is a 404 — a set you picked from a
 * DIFFERENT language's list still has to load.
 */
function setLanguage(setId) {
  const names = pickerMeta?.names;
  if (!names) return 'en';
  if (names[state.ssPickerLang]?.[setId]) return state.ssPickerLang;
  if (names.en?.[setId]) return 'en';
  const owner = LANGUAGES.find(l => names[l.code]?.[setId]);
  return owner?.code || 'en';
}

let openRun = 0; // counts renderSetMode calls, see isCurrent there

/** No set chosen: the list of sets. */
async function openPicker(root, controls, stickyBar, isCurrent) {
  // This mode's chrome has nothing to act on. applyModeUI has already shown it (it works
  // per MODE, and cannot know whether a set is picked); overriding here holds until the
  // next mode switch re-runs applyModeUI.
  if (controls) controls.style.display = 'none';
  if (stickyBar) {
    stickyBar.style.display = 'flex';
    stickyBar.classList.remove('set-open-bar');
  }
  hideStatusBar();
  // An empty #stats still paints its rounded background, so it is hidden outright.
  const stats = document.getElementById('stats');
  if (stats) {
    stats.textContent = '';
    stats.style.display = 'none';
  }
  root.replaceChildren(el('p', 'set-loading', 'Loading sets…'));
  try {
    await loadPickerMeta();
  } catch (err) {
    if (isCurrent()) root.replaceChildren(el('p', 'set-loading', `Could not load the set list: ${err.message}`));
    return;
  }
  if (isCurrent()) renderPicker(root); // or a click landed while the list was loading
}

/** The chosen set's cards, or null when another set or mode was opened meanwhile. */
async function fetchOpenSet(isCurrent) {
  // setLanguage reads the set list. After a reload the picker has not loaded it yet, and
  // without it every set opened in English, ticks included. Without a list at all, the
  // English set is still the best guess.
  await loadPickerMeta().catch(() => {});
  if (!isCurrent()) return null;
  // LOAD-BEARING: the fetch language comes from the SET's own namespace, never from the
  // picker's current language. zh-Hant/th/id sets share no ids with English, so
  // /en/sets/SC2b is a 404 — and browsing the picker in Thai while sv05 is the chosen set
  // must not make sv05 suddenly unfetchable.
  return router.getSetCards(state.ssTarget, { lang: setLanguage(state.ssTarget) });
}

function showSetError(root, err) {
  const fail = el('div', 'set-loading', `Could not load ${state.ssTarget}: ${err.message} `);
  const retry = el('button', 'banner-retry-btn', '↺ Retry');
  retry.addEventListener('click', () => renderSetMode());
  fail.appendChild(retry);
  root.replaceChildren(fail);
}

/** Entry point, called by main.js's MODE_ENTER. Idempotent. */
export async function renderSetMode() {
  const root = app();
  if (!root) return;
  const controls = document.getElementById('set-controls');

  const stickyBar = document.getElementById('set-bar');

  // A mode switch or another set can land while this one is loading. Its answer is then
  // dropped: painted, it would show one set while Clear and the progress act on another.
  const run = ++openRun;
  const isCurrent = () => run === openRun && state.appMode === 'set';

  if (!state.ssTarget) {
    await openPicker(root, controls, stickyBar, isCurrent);
    return;
  }

  if (controls) controls.style.display = 'flex';
  // Same bar, different contents — see renderSetBar for why it is never hidden.
  if (stickyBar) stickyBar.style.display = 'flex';
  // Undo the picker branch's override — renderSetStats fills it in a moment.
  const stats = document.getElementById('stats');
  if (stats) stats.style.display = '';

  // Already in memory from an earlier visit to this same set — repaint without a fetch.
  // applyModeUI only toggles `display`, so switching away and back is common, and the
  // set's card list cannot change within one document.
  if (openSet?.id === state.ssTarget && openCards.length) {
    paintSet(root);
    return;
  }

  root.textContent = '';
  root.appendChild(el('p', 'set-loading', 'Loading cards…'));
  forgetSet(); // or Clear would name the last set
  tickView.reset();
  setTotalTarget(null); // the last set's prices stop loading

  let res;
  try {
    res = await fetchOpenSet(isCurrent);
  } catch (err) {
    if (isCurrent()) showSetError(root, err);
    return;
  }
  if (!res) return;
  // Only a set with a card TCGdex has no scan for needs the list of hosted ones.
  if (res.cards?.some(c => !assetBaseFor(c))) await loadImageIndex();
  if (!isCurrent()) return;

  openCards = res.cards || [];
  if (openCards.length)
    seenLists.set(
      listKey(setLanguage(state.ssTarget), state.ssTarget),
      openCards.map(c => String(c.localId)),
    );
  openSet = {
    ...res.set,
    // The live response carries the authoritative count; sets.json is the fallback for
    // a snapshot build that predates `counts`.
    count: res.set?.count || state.ssCardCounts[state.ssTarget] || null,
  };
  // The page title is the SET NAME in this mode, and the name only exists once this
  // fetch resolves — main.js has the id long before it has the name. NOT reusing
  // 'tcg:settings-changed': finishing a render is
  // not a settings change.
  document.dispatchEvent(new CustomEvent('tcg:set-loaded'));
  paintSet(root);
}

/** The chosen set's display name, for main.js's per-mode title table. */
export function openSetName() {
  return openSet?.name || setDisplayName(pickerMeta, state.ssTarget, state.ssPickerLang) || state.ssTarget || null;
}

/**
 * Ticked cards of the OPEN set, as print metadata.
 *
 * Read by js/ui/print.js, mirroring how masterMetas reads state._meta and tmsMetas
 * reads state.tmsPokeCache. This mode keeps no meta index — tiles are built and
 * discarded — so the metas are synthesised from `openCards`, which is exactly what
 * tmsMetas does with its own cache.
 *
 * THREE filters, all load-bearing: state.ssChecked holds ids from every set you have
 * ever ticked (hence belongsToSet); the same set may have been ticked in another
 * LANGUAGE, which is a different goal and does not belong in this print job; and a set
 * can be re-opened after ticks were made against a different set, so an id with no
 * matching card in openCards is skipped rather than printed as a blank.
 */
export function setModeMetas() {
  if (!state.ssTarget || !openCards.length) return [];
  const def = openLanguage(),
    metas = [];
  for (const card of openCards) {
    const id = `${def.badge}_${card.id}`;
    if (!state.ssChecked.has(id)) continue;
    // With prints tracked: one sheet entry per ticked print (prints-model.expandMeta).
    if (state.printView !== 'off') metas.push(...expandMeta(cardMeta(card, def), id, openPrints.get(id) || [], state.ssPrints));
    else metas.push(cardMeta(card, def));
  }
  return metas;
}

/** Every card of the open set as a checklist line, `owned` or not (prints-model.checklistRows). */
export function setModeChecklist() {
  if (!state.ssTarget) return [];
  const def = openLanguage();
  return openCards.flatMap(card => {
    const id = `${def.badge}_${card.id}`;
    const list = state.printView !== 'off' ? openPrints.get(id) : [];
    return checklistRows(cardMeta(card, def), id, list, state.ssChecked, state.ssPrints);
  });
}

/** Header + grid for whatever is in openSet/openCards. Pure DOM, no fetching. */
function paintSet(root) {
  root.textContent = '';
  installTiles(root);
  renderSetBar();
  showStatusBar();
  // ONE tile per card, in the set's own language. This used to be one tile per card per
  // language — 12× the DOM, 11 of them guaranteed 404s for any single-namespace set, and
  // a question the picker had already answered.
  const code = openSet?.lang || setLanguage(state.ssTarget);
  const def = LANGUAGES.find(l => l.code === code) || LANGUAGES[0];
  openNote = copiedNote(openCards, def.label.replace(/\s*\([^)]*\)\s*$/, ''));
  if (openNote) root.appendChild(el('p', 'set-note', openNote.set));
  const grid = el('div', 'cards-grid');
  openPrints.clear();
  for (const card of openCards) {
    const list = printsOf(card.variants);
    if (tracksPrints(list)) openPrints.set(`${def.badge}_${card.id}`, list);
  }
  for (const card of openCards) {
    const list = openPrints.get(`${def.badge}_${card.id}`);
    // Tiles view: one tile per print, in place of the card's single tile.
    if (list && state.printView === 'tiles') {
      for (const pr of list) grid.appendChild(cardTile(card, def, pr));
    } else {
      grid.appendChild(cardTile(card, def));
    }
  }
  root.appendChild(grid);
  syncEmptyView();
  setTotalTarget({
    setKey: `${def.badge}_${openSet?.id}`,
    cards: openCards.map(c => ({ id: `${def.badge}_${c.id}`, keys: printsOf(c.variants).map(p => p.key) })),
  });
  renderSetStats();
}

/**
 * Repaint the open set in the current print view (js/ui/printview.js). Nothing to do on
 * the picker, or before the set's cards have arrived — the first paint will use it.
 */
export function repaintSet() {
  const root = app();
  // Only while this mode is ON SCREEN: paintSet also shows this mode's bars. Entering
  // the mode later repaints the open set anyway (renderSetMode), in whatever view is set.
  if (state.appMode !== 'set') return;
  if (!root || !state.ssTarget || openSet?.id !== state.ssTarget || !openCards.length) return;
  paintSet(root);
}
