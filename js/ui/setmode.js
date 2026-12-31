// =============================================================================
// ui/setmode.js — Sets: complete one expansion, start to finish.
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

import { state, saveSetChk, saveSsPrints, saveSetGalleries, saveSetTarget, saveSetPicker, rememberPlace } from '../state.js';
import { LANGUAGES } from '../config.js';
import { router } from '../api/router.js';
import { hostedEnKey, listedImageBase, standInBase } from '../api/card-image-model.js';
import { loadImageIndex, localImage } from '../api/local-images.js';
import { loadOverrides } from '../api/overrides.js';
import { cardIdOf, isWhole, mkTile, mkArt, syncTile, tickTiles, tilesOfCard, onTiles, versionsSplit, versionsStacked } from './tile.js';
import { openPreview } from './preview.js';
import { expansionCard } from './expansion-card.js';
import { imgMeta } from '../api/img-cache.js';
import { ask, confirmUntick } from './ask.js';
import { el, syncTickAll } from './dom.js';
import {
  setTally,
  setDisplayName,
  setSize,
  buildSetList,
  matchesSetQuery,
  groupSetsBySeries,
  belongsToSet,
  pickerLanguages,
  copiedNote,
  listKey,
  extraCards,
  galleryOf,
  shownSet,
  sumTallies,
  versionTally,
} from './setmode-model.js';
import { formatSetDate } from './dashboard-model.js';
import {
  printsOf,
  tracksPrints,
  printId,
  applyPrint,
  applyCard,
  clearPrintsOf,
  clearsPrints,
  slotCount,
  soleVersion,
  expandMeta,
  checklistRows,
} from './prints-model.js';
import { countVersions } from '../api/versions-model.js';
import { keepPlace, noteVersions } from './versions-notice.js';
import { createListTools } from './list-tools.js';
import { dexFinder } from '../api/match-model.js';
import { sortCards } from './mset-model.js';
import { setTotals } from './set-total-model.js';
import { bulkTicks } from './undo.js';
import { createTickView } from './tick-view.js';

// Cards for the currently-open set, so a print-view change repaints without refetching.
let openSet = null; // { id, name, releaseDate, symbol, serie, count, lang }
let openCards = []; // the provider's card array, its gallery's after its own
// The open set, and its gallery when that counts along: [{ id, label, set, cards }]
let openParts = [];
const partOf = new Map(); // card → the one of openParts it is in
let pickerMeta = null; // data/sets.json, loaded once
let pickerCopied = {}; // language code → sets whose card list is a copy (router.copiedSets)
let pickerExtra = new Map(); // listKey → how many cards data/overrides.json adds to that set
const seenLists = new Map(); // listKey → local ids, for the sets opened since the page loaded
let pickerRows = []; // buildSetList output for rowsCacheKey
let rowsCacheKey = null; // the language and joined galleries pickerRows was built for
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
  [pickerMeta, pickerCopied, pickerExtra] = [meta, copied, extraCards(overrides)];
  // Cache the denominators on state so the header can show one before the set loads.
  state.ssCardCounts = pickerMeta.counts || {};
  return pickerMeta;
}

/** Rows for the current language, memoised until it changes. */
function currentRows() {
  const key = [state.ssPickerLang, ...state.ssGalleries].join();
  if (rowsCacheKey !== key) {
    pickerRows = buildSetList(pickerMeta || {}, { lang: state.ssPickerLang, copied: pickerCopied, joined: state.ssGalleries });
    rowsCacheKey = key;
  }
  return pickerRows;
}

function renderPicker(root) {
  root.textContent = '';
  // The search / language / sort row goes in the STICKY bar, not the page body, so it
  // stays reachable while you scroll 200 sets.
  const bar = document.getElementById('set-bar') || el('div');
  bar.textContent = '';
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
  root.append(list);
  paintPickerList(list);
}

const localIds = cards => cards.map(c => String(c.localId));

/** The progress of one part of the open set, in its own language. */
const partTally = ({ id, set, cards }) =>
  setTally(state.ssChecked, id, openBadge(), setSize(set?.count || state.ssCardCounts[id]), localIds(cards));

/** The open set's progress in cards, its gallery's included when they count along. */
const openTally = () => sumTallies((openParts.length ? openParts : [{ id: state.ssTarget, cards: [] }]).map(partTally));

/** What the page counts now: cards, or in Stacked and Split their versions. */
function countOf(tally, cards) {
  if (state.printView === 'off') return { have: tally.cards, total: tally.total, unnamed: 0 };
  const listed = cards.map(c => `${openBadge()}_${c.id}`).map(id => ({ id, keys: keysFor(id) }));
  return versionTally(tally, listed, book);
}
const unit = () => (state.printView === 'off' ? 'card' : 'version');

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
  const tallyOf = ({ id, count }) => {
    const key = listKey(state.ssPickerLang, id);
    return setTally(state.ssChecked, id, badge, setSize(count, pickerExtra.get(key)), seenLists.get(key));
  };
  const prog = sumTallies([row, ...(row.gallery ? [row.gallery] : [])].map(tallyOf));
  const card = expansionCard(
    {
      id: row.id,
      name: row.name,
      plus: row.gallery?.label,
      date: row.date,
      symbol: row.symbol,
      logo: row.logo,
      owned: prog.cards,
      total: prog.total,
      pct: prog.pct,
    },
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
  setParts([]);
}

function setParts(parts) {
  openParts = parts;
  openCards = parts.flatMap(p => p.cards);
  partOf.clear();
  for (const p of parts) for (const c of p.cards) partOf.set(c, p);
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

/** Back to the list of sets. */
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
  const { id, set } = partOf.get(card);
  const base = assetBaseFor(card) || (state.standInArt ? standInBase(code, set?.serie?.id, id, card.localId) : null);
  const enKey = hostedEnKey(code, id, card.localId, state.standInArt);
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
  const { id, set } = partOf.get(card);
  return {
    name: { en: card.name, native: (state.nativeNames[def.badge] || {})[card.species || card.name] || null },
    setName: set?.name || id,
    num: `#${card.localId}`,
    lang: def.badge,
    langColor: def.color,
    symSrc: set?.symbol || openSet?.symbol || null,
    variants: card.variants,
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
    label: card.name,
    art: mkArt(shown, meta.imgSources),
    print,
    chips: !print && state.printView !== 'off' ? openPrints.get(cardId) : null,
    opens: versionsStacked(),
    list: state.listView,
    variants: card.variants,
    note: card.via ? openNote?.card || 'Copied from another set' : null,
  });
  syncTile(tile, book);
  tickView.place(tile);
  return tile;
}

/**
 * Change one card's ticks through `mutate`, then repaint, save and recount.
 * @param {boolean} undoable it clears more than what was clicked, so the bar offers it back
 */
function changeCard(tile, mutate, undoable) {
  if (undoable) bulkTicks(book, openSetName(), saveTicksHere(), mutate);
  else mutate();
  tilesOfCard(tile).forEach(t => syncTile(t, book));
  tickView.touched();
  saveTicks();
  renderSetStats();
}

const openPlace = () => ({ mode: 'set', set: state.ssTarget, lang: openLanguage().code });

function saveTicks(place = openPlace()) {
  saveSsPrints();
  saveSetChk();
  rememberPlace(place);
}

/** saveTicks for a bulk change: its undo is about this set, whichever is open by then. */
function saveTicksHere() {
  const place = openPlace();
  return () => saveTicks(place);
}

const tiles = (only = '') => [...(app()?.querySelectorAll(`.card[data-id]${only}`) || [])];
const shownTiles = () => tiles(':not(.tile-out)');

// All / Missing / Owned. Another set starts at All again (renderSetMode), unless Home asked
// for its missing cards.
const tickView = createTickView(
  book,
  () => {
    tiles().forEach(tickView.place);
    syncEmptyView();
    renderSetStats();
  },
  (tile, seen) => tools.fits(tile, seen),
);

let askedView = null;
/** Open the chosen set on a view (Home's "Show missing cards"). */
export function showSetView(view) {
  askedView = view;
}

const emptyView = {
  owned: 'You have no card of this set yet.',
  missing: 'Nothing is missing: you have every card.',
  unnamed: 'Every card you have has a version.',
};

/** Say why the grid is empty when the view leaves nothing. */
function syncEmptyView() {
  document.getElementById('set-empty')?.remove();
  if (!openCards.length || shownTiles().length) return;
  const note = el('p', 'empty-note', tools.filtering ? 'No card fits these filters.' : emptyView[tickView.view]);
  note.id = 'set-empty';
  app().append(note);
}

const cardOf = cardId => openCards.find(c => `${openBadge()}_${c.id}` === cardId);

function installTiles(root) {
  if (root.dataset.delegated) return;
  root.dataset.delegated = '1';
  onTiles(root, '.card[data-id]', {
    book,
    toggle(tile, cardId, key, off) {
      const change = () =>
        key
          ? applyPrint(state.ssChecked, state.ssPrints, cardId, key, !off && !state.ssPrints.has(printId(cardId, key)), keysFor(cardId))
          : applyCard(state.ssChecked, state.ssPrints, cardId, !off && !state.ssChecked.has(cardId));
      changeCard(tile, change, !key && clearsPrints(state.ssChecked, state.ssPrints, cardId));
    },
    versionsOf: cardId => ({ prints: openPrints.get(cardId) || [], sole: soleVersion(cardOf(cardId)?.variants) }),
    preview(cardId, print, ticks) {
      const card = cardOf(cardId);
      if (card) openPreview(cardMeta(card, openLanguage()), { cardId, ownSet: true, print, here: 'set' }, null, ticks);
    },
  });
}

// The order of an open set; another set starts by number again.
let order = 'number';

const tools = createListTools({
  orders: [
    ['Card number', 'number', 'number-'],
    ['Pokédex', 'dex', 'dex-'],
    ['Name', 'name', 'name-'],
    ['Price', 'price', 'price-'],
  ],
  order: () => order,
  setOrder(next) {
    order = next;
    placeInOrder();
  },
  resort: () => placeInOrder(),
  tiles: () => tiles(),
  view: () => tickView,
  refilter() {
    tiles().forEach(tickView.place);
    syncEmptyView();
    renderSetStats();
  },
});

/** The switch for the open set's gallery in More; hidden for a set without one. */
function syncGallerySwitch() {
  const gallery = galleryOf(state.ssTarget);
  const there = !!gallery && !!pickerMeta?.names?.[openLanguage().code]?.[gallery.id];
  document.getElementById('set-gallery-row').hidden = !there;
  if (!there) return;
  document.getElementById('set-gallery-name').textContent = `Include ${gallery.label}`;
  document.getElementById('set-gallery').checked = state.ssGalleries.has(state.ssTarget);
}

/** Inline-onchange target (More): the open set with or without its gallery. */
export async function setGallery(on) {
  const id = state.ssTarget;
  if (!id || !openParts.length) return;
  if (on) state.ssGalleries.add(id);
  else state.ssGalleries.delete(id);
  saveSetGalleries();
  if (!on) setParts(openParts.slice(0, 1));
  else {
    const part = await fetchGallery(id, openSet.lang).catch(() => null);
    // The switch may be off again by now, or another set open.
    if (state.ssTarget !== id || !openParts.length || !state.ssGalleries.has(id)) return;
    if (!part) {
      state.ssGalleries.delete(id);
      saveSetGalleries();
      document.getElementById('set-gallery').checked = false;
      ask.tell(`Could not load the ${galleryOf(id).label}. Try again later.`);
      return;
    }
    if (openParts.length > 1) return;
    setParts([openParts[0], part]);
  }
  if (state.appMode === 'set') paintSet(app());
}

/** A heading above each part of a set with its gallery, while they stand one after the other. */
function placeHeads(grid) {
  grid.querySelectorAll('.part-head').forEach(h => h.remove());
  if (openParts.length < 2 || !order.startsWith('number')) return;
  const badge = openBadge(),
    all = tiles();
  for (const part of openParts) {
    const ids = new Set(part.cards.map(c => `${badge}_${c.id}`)),
      first = all.find(t => ids.has(cardIdOf(t)));
    if (!first) continue;
    const head = el('h2', 'part-head', part.label);
    head.append(el('span', 'part-count'));
    head.dataset.part = part.id;
    first.before(head);
  }
}

/** How far each part is; no heading above nothing. */
function countParts() {
  const heads = app()?.querySelectorAll('.part-head');
  if (!heads?.length) return;
  const shown = new Set(shownTiles().map(cardIdOf)),
    badge = openBadge();
  for (const head of heads) {
    const part = openParts.find(p => p.id === head.dataset.part),
      { have, total } = countOf(partTally(part), part.cards);
    head.lastChild.textContent = `${have} of ${total} ${unit()}s`;
    head.hidden = !part.cards.some(c => shown.has(`${badge}_${c.id}`));
  }
}

/** Put the tiles on the page in the chosen order. */
function placeInOrder() {
  const grid = app()?.querySelector('.cards-grid');
  if (!grid) return;
  const badge = openBadge(),
    at = new Map(openCards.map((c, i) => [`${badge}_${c.id}`, i])),
    dexOf = order.startsWith('dex') ? dexFinder(state.speciesCatalog, state.nativeNames[badge]) : () => null;
  const cards = tiles().map(tile => {
    const i = at.get(cardIdOf(tile));
    // By number is the order the set comes in: TG01 and the like go after the rest.
    return { tile, name: openCards[i].name, num: String(i + 1), dex: dexOf(openCards[i].name), price: tools.priceOfTile(tile) };
  });
  grid.append(...sortCards(cards, order).map(c => c.tile));
  placeHeads(grid);
  countParts();
}

/** The open set, for the panel above its cards (list-tools.js). */
function pricedSet(def) {
  const cards = openCards.map(c => ({ id: `${def.badge}_${c.id}`, keys: printsOf(c.variants).map(p => p.key) }));
  return {
    id: `${def.badge}_${openSet?.id}`,
    name: openSetName(),
    cards,
    ownSet: true,
    count() {
      const { have, total, unnamed } = countOf(openTally(), openCards);
      return { have, total: total ?? cards.length, unit: unit(), unnamed };
    },
    ofCards() {
      const { cards: have, total } = openTally();
      return { have, total: total ?? cards.length, partly: cards.filter(c => tickView.isPartly(c.id)).length };
    },
    missing: () => cards.filter(c => !state.ssChecked.has(c.id)),
    totals: prices => setTotals(cards, prices, state.ssChecked, state.ssPrints, { perPrint: state.printView !== 'off' }),
    meta(id) {
      const card = openCards.find(c => `${def.badge}_${c.id}` === id);
      return card ? cardMeta(card, def) : null;
    },
  };
}

/** The one place that recomputes the header numbers, from the checklist. */
function renderSetStats() {
  const prog = openTally();
  const { have, total } = countOf(prog, openCards);
  tickView.count({ have, total: total ?? openCards.length });
  // Where versions are counted, Print ticked prints each ticked one (print.js).
  const mine = new Set(openCards.map(c => `${openBadge()}_${c.id}`).filter(id => state.ssChecked.has(id)));
  const pb = document.getElementById('btn-set-print-sel');
  if (pb) pb.textContent = `Print ticked cards (${state.printView === 'off' ? prog.cards : slotCount(mine, state.ssPrints)})`;
  const shown = shownTiles(),
    about = tools.about();
  const allTicked = shown.length > 0 && shown.every(t => isWhole(t, book, about));
  countParts();
  syncTickAll('set', { allTicked, anyTicked: prog.cards > 0, view: tickView.view });
  tools.sync();
}

// ── NO LANGUAGE FILTER HERE, DELIBERATELY ─────────────────────────────────────
//
// This mode used to carry a copy of Master sets' twelve language pills. That was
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

/** Inline-onclick target: tick every tile you see. */
export function selectAllSet() {
  const shown = shownTiles();
  if (!shown.length) return;
  bulkTicks(book, openSetName(), saveTicksHere(), () => tickTiles(shown, true, book, tools.about()));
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

/** Inline-onclick target: untick THIS set in ITS language, nothing else. */
export async function resetSet() {
  if (!state.ssTarget) return;
  const { badge } = openLanguage();
  const ids = openParts.length ? openParts.map(p => p.id) : [state.ssTarget];
  const mine = cardId => ids.some(id => belongsToSet(cardId, id, badge));
  const n = [...state.ssChecked].filter(mine).length;
  if (!(await confirmUntick(n, openSetName()))) return;
  bulkTicks(book, openSetName(), saveTicksHere(), () => {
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

/** The buttons above the cards and More have nothing to work on until the set is there (css). */
const showOpenSetParts = on => document.body.classList.toggle('set-open', on);

let openRun = 0; // counts renderSetMode calls, see isCurrent there

/** No set chosen: the list of sets. */
async function openPicker(root, isCurrent) {
  showOpenSetParts(false);
  tools.show(null);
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
  const id = state.ssTarget,
    lang = setLanguage(id);
  const [res, gallery] = await Promise.all([router.getSetCards(id, { lang }), state.ssGalleries.has(id) ? fetchGallery(id, lang) : null]);
  return { ...res, gallery };
}

/** The gallery of a set, as one of openParts; null when this language has none. */
async function fetchGallery(setId, lang) {
  const gallery = galleryOf(setId);
  if (!gallery || !pickerMeta?.names?.[lang]?.[gallery.id]) return null;
  const res = await router.getSetCards(gallery.id, { lang });
  return partFrom(gallery, res, lang);
}

async function partFrom({ id, label }, res, lang) {
  const cards = res.cards || [];
  if (cards.length) seenLists.set(listKey(lang, id), localIds(cards));
  // Only a set with a card TCGdex has no scan for needs the list of hosted ones.
  if (cards.some(c => !assetBaseFor(c))) await loadImageIndex();
  return { id, label: label || res.set?.name || id, set: res.set, cards, noVersions: res.noVersions };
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

  // A mode switch or another set can land while this one is loading. Its answer is then
  // dropped: painted, it would show one set while Clear and the progress act on another.
  const run = ++openRun;
  const isCurrent = () => run === openRun && state.appMode === 'set';

  state.ssTarget = shownSet(state.ssTarget, state.ssGalleries); // from Home, a link or before it was joined
  if (!state.ssTarget) {
    await openPicker(root, isCurrent);
    return;
  }

  // Already in memory from an earlier visit to this same set — repaint without a fetch.
  // applyModeUI only toggles `display`, so switching away and back is common, and the
  // set's card list cannot change within one document.
  if (openSet?.id === state.ssTarget && openSet.lang === setLanguage(state.ssTarget) && openCards.length) {
    if (askedView) tickView.set(askedView);
    askedView = null;
    paintSet(root);
    if (openGaps.length) retryVersions(root, isCurrent);
    return;
  }

  showOpenSetParts(false);
  forgetSet(); // or Untick all would name the last set
  root.replaceChildren(el('p', 'set-loading', 'Loading cards…'));
  tickView.reset();
  if (askedView) tickView.set(askedView);
  askedView = null;
  tools.show(null); // the last set's prices stop loading
  order = 'number';

  let res;
  try {
    res = await fetchOpenSet(isCurrent);
  } catch (err) {
    if (isCurrent()) showSetError(root, err);
    return;
  }
  if (!res) return;
  const main = await partFrom({ id: state.ssTarget }, res, setLanguage(state.ssTarget));
  if (!isCurrent()) return;

  setParts([main, ...(res.gallery ? [res.gallery] : [])]);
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
  noteGaps(res);
}

let openGaps = []; // whose versions TCGdex did not answer for, in the open set

function noteGaps({ noVersions = [], gallery }) {
  openGaps = [...noVersions, ...(gallery?.noVersions || [])];
  noteVersions(`set ${openSet.lang} ${openSet.id}`, openGaps);
}

/** The set is on the page without its versions: ask again, and draw it again when they come. */
async function retryVersions(root, isCurrent) {
  const shown = openCards;
  const res = await fetchOpenSet(isCurrent).catch(() => null);
  if (!res || !isCurrent()) return;
  const main = await partFrom({ id: state.ssTarget }, res, setLanguage(state.ssTarget));
  // Another set, or its gallery joined or left meanwhile: that drew the page anew.
  if (!isCurrent() || openCards !== shown) return;
  const parts = [main, ...(res.gallery ? [res.gallery] : [])];
  noteGaps(res);
  if (countVersions(parts.flatMap(p => p.cards)) <= countVersions(shown)) return;
  setParts(parts);
  keepPlace('#set-app .card[data-id]', () => paintSet(root));
}

/** What stands beside the open set's name (list-head.js). */
export const openSetInfo = () => ({ symbol: openSet?.symbol, note: openSet?.releaseDate && formatSetDate(openSet.releaseDate) });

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
  document.getElementById('set-view').append(tickView.el);
  document.getElementById('set-filter').append(tools.button);
  syncGallerySwitch();
  showOpenSetParts(true);
  // ONE tile per card, in the set's own language. This used to be one tile per card per
  // language — 12× the DOM, 11 of them guaranteed 404s for any single-namespace set, and
  // a question the picker had already answered.
  const code = openSet?.lang || setLanguage(state.ssTarget);
  const def = LANGUAGES.find(l => l.code === code) || LANGUAGES[0];
  tools.begin(`${def.badge}_${openSet?.id}`);
  root.append(tools.el);
  const langName = def.label.replace(/\s*\([^)]*\)\s*$/, '');
  openNote = null;
  openParts.forEach((p, i) => (openNote ||= copiedNote(p.cards, langName, i ? `its ${p.label}` : undefined)));
  if (openNote) root.appendChild(el('p', 'set-note', openNote.set));
  const grid = el('div', 'cards-grid');
  openPrints.clear();
  for (const card of openCards) {
    const list = printsOf(card.variants);
    if (tracksPrints(list)) openPrints.set(`${def.badge}_${card.id}`, list);
  }
  for (const card of openCards) {
    const list = openPrints.get(`${def.badge}_${card.id}`);
    // Split: one tile per print, in place of the card's single tile.
    if (list && versionsSplit()) {
      for (const pr of list) grid.appendChild(cardTile(card, def, pr));
    } else {
      grid.appendChild(cardTile(card, def));
    }
  }
  root.appendChild(grid);
  if (order !== 'number') placeInOrder();
  else placeHeads(grid);
  syncEmptyView();
  tools.show(pricedSet(def));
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
