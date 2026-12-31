// =============================================================================
// ui/masterset.js — Master sets: render + interactions.
//
// Owns: the per-era / per-set card grid (renderBySet), the language summary button,
// the Pokémon chips, the Asian card injection (rows from api/jp-source.js and
// api/asian-source.js, DOM built here),
// the data orchestrator (buildAll) and refresh/clear/reset/sort. A tile is built in
// tile.js and the preview is preview.js, both shared with the other modes. Card data
// comes through api/router.js.
// =============================================================================

import {
  state,
  changeMset,
  msetOf,
  msetPlace,
  msetTicks,
  rememberPlace,
  loadCache,
  saveCache,
  clearCardCache,
  removeTmsCache,
} from '../state.js';
import { LANGUAGES, BADGE_ORDER, CACHE_TTL } from '../config.js';
import { limitlessJpUrl, tcgdexSymbolUrl } from '../api/images.js';
import { tcgdexCardBase, standInBase, hostedEnKey } from '../api/card-image-model.js';
import { ASIAN_LANGS, asianArt, getAsianCards } from '../api/asian-source.js';
import { resetHealth, router } from '../api/router.js';
import { newerList, sameCards } from '../api/refresh-model.js';
import { loadImageIndex, localImage } from '../api/local-images.js';
import { getJpCards } from '../api/jp-source.js';
import { loadJpVersions } from '../api/jp-versions.js';
import { jpImageKeyFor } from '../api/jp-model.js';
import {
  printsOf,
  tracksPrints,
  printId,
  applyPrint,
  applyCard,
  clearsPrints,
  printTotals,
  printUnset,
  slotCount,
  soleVersion,
} from './prints-model.js';
import {
  mkTile,
  mkArt,
  syncTile,
  tickTiles,
  tilesOfCard,
  onTiles,
  cardIdOf,
  isWhole,
  versionsSplit,
  versionsStacked,
  JP_LANG,
  NOT_WHOLE,
} from './tile.js';
import { openPreview } from './preview.js';
import { clearImgFailures, imgMeta } from '../api/img-cache.js';
import { escapeHtml, escapeUrl } from './html.js';
import { ask, confirmUntick, historySettled } from './ask.js';
import { syncTickAll, el as mkEl } from './dom.js';
import { estimateGridHeight } from './grid-height.js';
import { seriesNames, eraKey, eraLabel } from './era-model.js';
import { setNavReset, setNavRebuild, setNavSync, setNavFilter } from './setnav.js';
import { bulkTicks } from './undo.js';
import { createTickView } from './tick-view.js';
import { createListTools } from './list-tools.js';
import { setTotals } from './set-total-model.js';
import { gatherCards, loadOrder } from './mset-order.js';
import { toggleBlockCollapsed, applyCollapseState, resetCollapse } from './collapse.js';
import { cacheAge } from './notify-model.js';
import { record as recordNotice, withdraw } from './notify.js';
import { keepPlace, noteVersions } from './versions-notice.js';
import { countVersions, gapsOf, keepVersions } from '../api/versions-model.js';
import { cardPlace, hasTile, mirrorTileId, mirrorLangs, cardListShare, mirrorNotice, ownSetLangs } from './mirror-model.js';
import { getSetMeta as snapshotSetMeta } from '../api/providers/snapshot.js';
import { byOf, hasLook, inNumberOrder, isFlat, listKey, msetName, orderOf } from './mset-model.js';
import { openMsetPicker as openMsetPickerModal } from './mset-picker.js';

// Running totals behind "84 of 207 cards", in cards or in versions (unit): countTicks walks the
// tiles once per render or bulk change, and a single tick adjusts them by a delta.
let statTotal = 0,
  statDone = 0;
let statUnnamed = 0; // the cards you have without a version
let statShown = 0; // cards the All / Missing / Owned view shows

/** What this page counts now. */
const unit = () => (state.printView === 'off' ? 'card' : 'version');

// Per-set tallies from the last countTicks: block → {vis, done}, for the side panel.
// A WeakMap: every render throws its set blocks away, and a Map would keep them all.
const blockTallies = new WeakMap();

/** Adjust one block's tally alongside the global one, and tell the sidebar. */
function bumpBlock(block, delta) {
  if (!block) return;
  const t = blockTallies.get(block);
  if (t) {
    t.done += delta;
    updCount(block, t.vis, t.done);
    setNavSync(block, t.vis, t.done);
  }
}

function renderStats() {
  if (state.appMode !== 'master') return;
  tools.sync();
  tickView.count({ have: statDone, total: statTotal });
  // With versions on, Print ticked prints one sheet cell per ticked print (print.js).
  const shown = new Set([...state.checked].filter(id => state._meta.has(id))); // the languages on the page
  const n = state.printView !== 'off' ? slotCount(shown, state.msPrints) : shown.size;
  const b = document.getElementById('btn-print-sel');
  if (b) b.textContent = `Print ticked cards (${n})`;
  const allDone = !!document.querySelector(SHOWN_TILES) && !hasLeft(document, SHOWN_TILES);
  syncTickAll('all', { allTicked: allDone, anyTicked: state.checked.size > 0, view: tickView.view });
}

/** Is there something for Tick all among these tiles? */
function hasLeft(root, selector) {
  const about = tools.about();
  return about ? [...root.querySelectorAll(selector)].some(t => !isWhole(t, book, about)) : !!root.querySelector(selector + NOT_WHOLE);
}

const part = id => document.getElementById(id);

const tools = createListTools({
  orders: [
    ['Set', 'new', 'old'],
    ['Card number', 'number', 'number-'],
    ['Pokédex', 'dex', 'dex-'],
    ['Name', 'name', 'name-'],
    ['Price', 'price', 'price-'],
  ],
  order: () => byOf(state.msOrder),
  setOrder: by => setOrder(orderOf(by, hasLook(state.msOrder))),
  resort: () => gather(part('dyn')),
  tiles: () => [...document.querySelectorAll('#dyn .card[data-id]')],
  view: () => tickView,
  langs: () => MASTER_LANGS.filter(b => state.activeLangs.has(b)),
  refilter: showTickView,
  extra: () => part('filter-more'),
});

/** Inline-onclick target: what is in Filters and leads away from it. */
export function closeFilters() {
  tools.closeFilters();
}

/** The cards on the page, for the panel above them (list-tools.js). */
function pricedMaster() {
  const cards = [...state._meta].map(([id, m]) => ({ id, keys: printsOf(m.variants).map(p => p.key) }));
  return {
    id: state.msId,
    name: setName(),
    cards,
    count: () => ({ have: statDone, total: statTotal, unit: unit(), unnamed: statUnnamed }),
    ofCards: () => ({
      have: cards.filter(c => state.checked.has(c.id)).length,
      total: cards.length,
      partly: cards.filter(c => tickView.isPartly(c.id)).length,
    }),
    missing: () => cards.filter(c => !state.checked.has(c.id)),
    totals: prices => setTotals(cards, prices, state.checked, state.msPrints, { perPrint: state.printView !== 'off' }),
    meta: id => state._meta.get(id) || null,
  };
}

const setName = () => msetName(msetOf(state.msId));

/** Inline-onclick target (More): every tick of the set, also in a language that is not shown. */
async function resetAll() {
  const n = state.checked.size;
  if (!(await confirmUntick(n, setName()))) return;
  bulkMaster(setName(), () => {
    state.checked.clear();
    state.msPrints.clear();
  });
  syncMasterTicks();
}

// ── ORDER ─────────────────────────────────────────────────────────────────────
const newestFirst = () => byOf(state.msOrder) !== 'old';

/** Another order for the open set. main.js draws it again on 'tcg:msets-changed'. */
async function setOrder(order) {
  const id = state.msId;
  await loadOrder(order);
  if (isFlat(state.msOrder) || isFlat(order)) resetCollapse();
  changeMset(id, { order });
  window.scrollTo(0, 0); // other cards stand here now
}

/**
 * Draw the cards that are already loaded again: another order, print view or choice
 * of languages. A no-op before the first load, which draws them that way itself.
 */
function rerenderMaster() {
  if (!painted) return;
  const y = window.scrollY,
    japanese = paintMaster(painted);
  window.scrollTo(0, y);
  // Too short without the Japanese sets: try again when they are in.
  if (window.scrollY < y) japanese?.then(() => window.scrollTo(0, y));
}
let painted = null; // what paintMaster drew last; null while a list is loading
let outdated = false; // `painted` got its versions while another page was open: draw it on the next visit
let asianPending = false; // the Japanese and other Asian sets are still on their way

// Every load and every paint takes a number. An answer that arrives when a newer one has
// started is dropped: it would add its cards to a page that has moved on.
let loadRun = 0,
  paintRun = 0;

/** Empty the grid and everything that indexes it. The blocks' ids and flags go with them. */
function clearGrid() {
  const container = document.getElementById('dyn');
  paintRun++;
  container.innerHTML = '';
  state._meta.clear();
  setNavReset();
  installCardDelegation(container);
  return container;
}

/** Draw a card list from scratch. Returns a promise for the Asian sets when they are shown. */
function paintMaster(data) {
  painted = data;
  outdated = false;
  const container = clearGrid(),
    run = paintRun;
  // Saved languages this mode does not know would show an empty page for no reason.
  if (state.activeLangs.size && !MASTER_LANGS.some(b => state.activeLangs.has(b))) state.activeLangs = new Set(['EN']);
  part('more-collapse-all').hidden = isFlat(state.msOrder); // one list has no sets
  part('same-pictures').checked = hasLook(state.msOrder);
  tools.begin(state.msId);
  renderBySet(data.cards, data.setNamesAll || {}, container, data.setMeta || { dates: {}, symbols: {} });
  const isCurrent = () => run === paintRun;
  // These go by Pokémon only.
  const parts = [state.activeLangs.has(JP_LANG.badge) && fetchAndInjectJPCards, shownLangs(ASIAN_LANGS).length && injectAsianCards].filter(
    add => add && state.pokemonList.length,
  );
  asianPending = parts.length > 0;
  part('ms-view').append(tickView.el);
  part('ms-filter').append(tools.button);
  gridChanged(container);
  if (!asianPending) return null;
  const all = parts.map(add =>
    add(container, isCurrent).catch(e => {
      console.warn('Asian cards failed:', e.message);
      if (add === fetchAndInjectJPCards) noteJpFailed();
    }),
  );
  return Promise.all(all).then(() => {
    if (!isCurrent()) return;
    asianPending = false;
    syncEmptyNotice(container);
  });
}

/** In an order of single cards: every tile into one block. */
function gather(container) {
  if (!painted || !isFlat(state.msOrder)) return;
  gatherCards(container, state.msOrder, () => mkSetBlock(setName(), setName(), null, 'c-green'), tools.priceOfTile);
}

/** The blocks on the page changed: the side panel, the collapse state and the totals follow. */
function gridChanged(container) {
  gather(container);
  applyCollapseState(container);
  setNavRebuild(container); // from the page: the Japanese sets land in between the others
  countTicks();
  document.getElementById('ms-price')?.replaceChildren(tools.el);
  tools.show(pricedMaster());
}

// Card interaction is DELEGATED: a few listeners on #dyn for the whole grid, rather than
// some per card. The demo set alone renders 776 cards (~2,300
// listeners); a popular Pokémon renders tens of thousands. Cards are identified
// by their data-id, which renderBySet already sets, so nothing has to be
// re-bound when the grid re-renders.

/**
 * Change one card's ticks through `mutate`, then bring its tiles, the header totals and
 * the set's sidebar tally in line by delta. Every single-card tick goes through here.
 * @param {boolean} undoable it clears more than what was clicked, so the bar offers it back
 */
function changeCard(el, cardId, mutate, undoable) {
  const tiles = tilesOfCard(el);
  const done = () => tiles.reduce((n, t) => n + tilePrints(t)[1], 0);
  const before = done(),
    wasUnnamed = isUnnamed(cardId);
  if (undoable) bulkMaster(setName(), mutate);
  else mutate();
  tiles.forEach(t => syncTile(t, book));
  const delta = done() - before;
  statDone += delta;
  statUnnamed += isUnnamed(cardId) - wasUnnamed;
  tickView.touched();
  bumpBlock(el.closest('.set-block'), delta);
  renderStats();
  saveTicks();
}

const saveTicks = () => saveTicksOf(state.msId);

function saveTicksOf(id) {
  msetTicks(id).save();
  rememberPlace(msetPlace(id));
}

/** Many ticks at once. The undo is for this set, also when another one is open by then. */
export function bulkMaster(where, mutate, id = state.msId) {
  const { cards, prints } = msetTicks(id);
  return bulkTicks({ mset: id, cards, prints }, where, () => saveTicksOf(id), mutate);
}

/** This mode's ticks, for tile.js. A card's prints ride on its _meta entry. */
const book = {
  get cards() {
    return state.checked;
  },
  get prints() {
    return state.msPrints;
  },
  keysOf: cardId => state._meta.get(cardId)?.printKeys || [],
  on: 'done',
};

// #dyn: Single set's tiles are .card too, and stay in the page (tests/pill-scope.test.mjs).
const SHOWN_TILES = '#dyn .card[data-id]:not(.tile-out)';

const tickView = createTickView(book, showTickView, (tile, seen) => tools.fits(tile, seen));

/** Open this mode on a view (Home's "Show missing cards"). */
export function showMasterView(view) {
  tickView.set(view);
  showTickView(); // a no-op before the first load, which draws the view that way itself
}

/** Another view was chosen: show and hide the tiles in place, and stay at the same set. */
function showTickView() {
  if (!painted) return;
  const container = document.getElementById('dyn');
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sticky-h')) || 0;
  const blocks = [...container.querySelectorAll('.set-block')];
  // Before the first set there is nothing to hold on to.
  const at = window.scrollY > 0 ? blocks.findIndex(b => b.getBoundingClientRect().bottom > top + 8) : -1;
  const seen = isFlat(state.msOrder) && at >= 0 ? firstTileBelow(container, top) : null;
  const gm = gridMetrics(container);
  for (const block of blocks) {
    const tiles = [...block.querySelectorAll('.card[data-id]')];
    tiles.forEach(tickView.place);
    const old = block.querySelector('.cards-grid');
    // A new element: the browser keeps the height it last saw for the old one (--cv-h).
    const grid = old.cloneNode(false);
    grid.append(...old.childNodes);
    setGridHeight(grid, gm);
    old.replaceWith(grid);
  }
  countTicks();
  if (at < 0) return;
  if (seen) {
    const tiles = [...container.querySelectorAll('.card[data-id]')],
      from = tiles.indexOf(seen);
    const next = tiles.slice(from).find(t => !t.classList.contains('tile-out')) || tiles.findLast(t => !t.classList.contains('tile-out'));
    next?.scrollIntoView({ block: 'center' });
    return;
  }
  const stay = blocks.slice(at).find(b => !b.classList.contains('set-out')) || blocks.findLast(b => !b.classList.contains('set-out'));
  stay?.scrollIntoView({ block: 'start' });
}

/** In an order of single cards there is one block, so a card is what to stay at. */
const firstTileBelow = (container, top) =>
  [...container.querySelectorAll(SHOWN_TILES)].find(t => t.getBoundingClientRect().bottom > top + 8) || null;

/** You have it, but which version is not known: what the line above the cards counts. */
const isUnnamed = cardId => state.printView !== 'off' && printUnset(state.checked, state.msPrints, cardId, book.keysOf(cardId));

/** [total, done] for one tile, in what the page counts — see printTotals. */
function tilePrints(el) {
  if (el.dataset.print) return [1, state.msPrints.has(el.dataset.id) ? 1 : 0];
  const id = el.dataset.id;
  return printTotals(state.checked, state.msPrints, id, state.printView === 'off' ? [] : book.keysOf(id));
}

/**
 * Delegated on #dyn once, for every render and for the Japanese sets that come in later:
 * a popular Pokémon has tens of thousands of tiles.
 */
function installCardDelegation(container) {
  if (container.dataset.delegated) return;
  container.dataset.delegated = '1';
  container.addEventListener('click', e => {
    const head = e.target.closest?.('.set-head');
    if (!head) return;
    const block = head.closest('.set-block');
    if (e.target.closest('.set-select-btn')) selectSet(block);
    else toggleBlockCollapsed(block);
  });
  onTiles(container, '.card[data-id]', {
    book,
    toggle(tile, cardId, key, off) {
      const change = () =>
        key
          ? applyPrint(state.checked, state.msPrints, cardId, key, !off && !state.msPrints.has(printId(cardId, key)), book.keysOf(cardId))
          : applyCard(state.checked, state.msPrints, cardId, !off && !state.checked.has(cardId));
      changeCard(tile, cardId, change, !key && clearsPrints(state.checked, state.msPrints, cardId));
    },
    versionsOf(cardId) {
      const m = state._meta.get(cardId);
      return m ? { prints: m.printList || [], sole: soleVersion(m.variants) } : null;
    },
    preview: (cardId, print, ticks) => openPreview(state._meta.get(cardId), { cardId, print, here: 'master' }, null, ticks),
  });
}

// ── SELECT ALL / SET ──────────────────────────────────────────────────────────
/** Tick all `tiles`, or untick them when all are ticked. `where` names them for the undo bar. */
function toggleTiles(nodes, where) {
  const tiles = [...nodes],
    about = tools.about(),
    on = tiles.some(t => !isWhole(t, book, about));
  bulkMaster(where, () => tickTiles(tiles, on, book, about));
  tiles.forEach(t => syncTile(t, book));
  tickView.touched();
  countTicks();
}
// Both act on the tiles you see, so not on the ones the view leaves out.
function selectSet(block) {
  toggleTiles(block.querySelectorAll('.card[data-id]:not(.tile-out)'), block.dataset.name);
}
function selectAll() {
  toggleTiles(document.querySelectorAll(SHOWN_TILES), setName());
}

/** Repaint every tick after an undo, a clear or another tab changed them. */
export function syncMasterTicks() {
  const tiles = document.querySelectorAll('#dyn .card[data-id]');
  tiles.forEach(t => syncTile(t, book));
  if (tickView.view !== 'all') tickView.reveal(tiles);
  countTicks();
}

// ── WHAT IS IN THE SET ───────────────────────────────────────────────────────
// A change goes through changeMset, whose 'tcg:msets-changed' makes main.js draw the set again,
// the same as after a change from search or another tab.

/** Inline-onclick target: add to the open set, or take out. */
export function openMsetPicker() {
  const id = state.msId;
  openMsetPickerModal({
    title: `Change “${setName()}”`,
    set: { pokes: state.pokemonList, parts: state.msParts, cameos: state.msCameos, langs: [...state.activeLangs] },
    onChange: set => changeMset(id, set),
  });
}

/** Inline-onchange target (More): the open set with or without its cameos. */
export function setCameos(on) {
  if (on !== state.msCameos) changeMset(state.msId, { cameos: on });
}

/** Inline-onchange target (Filters): the same pictures next to each other, whatever the order. */
export async function setSamePictures(on) {
  if (on !== hasLook(state.msOrder)) await setOrder(orderOf(byOf(state.msOrder), on));
}

/** The controls that follow what the set is made of. */
function syncSetParts() {
  const change = document.getElementById('btn-change-mset');
  if (change) change.textContent = state.msParts.length ? 'Cards and languages' : 'Pokémon and languages';
  const row = document.getElementById('more-cameos');
  if (!row) return;
  row.hidden = !state.pokemonList.length; // an illustrator is in no picture
  row.querySelector('input').checked = state.msCameos;
}

// ── DOM HELPERS ───────────────────────────────────────────────────────────────
// Which languages' tiles on an English card get art, and which a placeholder.
const TILE_LANGS = mirrorLangs();
// Every language this mode can show. Asian sets are lists of their own (injectAsianCards).
const MASTER_LANGS = [...TILE_LANGS.art, ...TILE_LANGS.placeholder, JP_LANG].map(l => l.badge);
const shownLangs = langs => langs.filter(l => state.activeLangs.has(l.badge));

/**
 * The message on each language whose card lists have gaps (TW, TH, ID, KR, SC), with how many
 * of its sets TCGdex has one for. data/sets.json is memoized, so after the first read this
 * costs no request; without the file the note says less. Once per session.
 */
function noteMirrorLangs() {
  snapshotSetMeta([])
    .catch(() => null)
    .then(meta => {
      for (const pl of shownLangs(ownSetLangs())) {
        recordNotice(mirrorNotice(pl, meta && cardListShare(meta, pl.code)), 'banner-amber', { once: `plang-${pl.badge}` });
      }
    });
}

// ── GRID HEIGHT HINT (content-visibility) ─────────────────────────────────────
// An off-screen .cards-grid counts for contain-intrinsic-block-size instead of its real
// height, so a flat guess makes the scroll bar lie and side-panel jumps land short.
// Measured, not restated from the CSS, where every size depends on the screen: one real
// tile in one real grid is laid out, read and thrown away again before anything is drawn.
// Once per render, because the grids themselves are built outside the page.
function gridMetrics(container) {
  const FALLBACK = { cols: 7, tilePx: 280, gapPx: 10, padPx: 16, linePx: 48 };
  if (!container) return FALLBACK;

  const probe = document.createElement('div');
  probe.className = 'cards-grid';
  // .cards-grid carries content-visibility:auto, which would let the browser SKIP
  // laying this out and hand back zeros. Force it to render.
  probe.style.cssText = 'content-visibility:visible;contain-intrinsic-block-size:auto none;';

  const wrap = document.createElement('div');
  wrap.className = 'img-wrap';
  // A div, not an <img>: .card-img is width:100% + aspect-ratio, so it resolves its own
  // height with no source, and this costs no network request.
  const img = document.createElement('div');
  img.className = 'card-img';
  wrap.appendChild(img);
  const card = mkTile({
    cardId: 'probe',
    name: '',
    localId: '1',
    badge: 'EN',
    color: '#000',
    art: wrap,
    label: 'M',
    variants: { normal: true },
    list: state.listView,
  });
  probe.append(card);
  container.appendChild(probe);

  let m = FALLBACK;
  try {
    const cs = getComputedStyle(probe);
    // On a laid-out grid this resolves auto-fill to a real track list, e.g.
    // "200px 200px 200px …" — column count and cell width for free.
    const tracks = cs.gridTemplateColumns.split(/\s+/).filter(Boolean);
    m = {
      cols: Math.max(1, tracks.length),
      tilePx: Math.round(card.getBoundingClientRect().height) || FALLBACK.tilePx,
      linePx: card.querySelector('.prow')?.offsetHeight || 0,
      gapPx: Math.round(parseFloat(cs.rowGap) || 0),
      padPx: Math.round((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)),
    };
  } catch {
    /* keep the fallback — a bad hint only costs scroll accuracy */
  }
  probe.remove();
  return m;
}
function mkEra(parent, text, series) {
  const e = document.createElement('div');
  e.className = 'era-label';
  e.textContent = text;
  if (series) e.dataset.series = series;
  parent.appendChild(e);
  return e;
}

// An in-flow banner at the top of #dyn. Only two exist — buildAll's "Loading…" and its
// failure banner with a Retry button — because both describe the page you are looking
// at; everything merely informational goes to Messages (notify.js) instead. Neither
// expires on a timer: the loading one is removed when the work finishes, and the failure
// one owns a control.
//
// NOT recorded there: "Loading…" is not news, and logging it put one more unread
// row in Messages on every Master render. The failure path records its own message.
function mkBanner(parent, html, cls) {
  const e = document.createElement('div');
  e.className = `banner ${cls}`;
  const body = document.createElement('div');
  body.className = 'banner-body';
  body.innerHTML = html;
  e.appendChild(body);
  parent.appendChild(e);
  return e;
}

// `nameText` is plain TEXT despite the old parameter name — buildSetsMap joins the
// localized set names with ' | '. It and symSrc both come from remote set metadata,
// so they go in as a text node and a property: interpolated into innerHTML, a quote
// in either would break out of the markup (symSrc landed inside a src="…" attribute
// right next to an inline onerror handler).
function mkSetBlock(name, nameText, symSrc, headClass) {
  const block = document.createElement('div');
  block.className = 'set-block';
  block.dataset.name = name; // what the side panel calls it, whatever languages are shown
  // .set-chevron is a real <button> rather than role=button on the head itself: the
  // head already contains .set-select-btn, and nesting one interactive element inside
  // another is invalid ARIA. A native button also gets Enter and Space for free, and
  // its click bubbles to the head's delegated handler, so there is no keydown code.
  block.innerHTML = `<div class="set-head ${headClass}"><div class="set-head-left"><div class="set-name-block"><span class="set-name-en"></span></div><span class="set-count"></span></div><div class="set-head-right"><button class="set-chevron" type="button" aria-expanded="true" aria-label="Collapse this set" title="Collapse this set">▾</button><button class="set-select-btn" type="button" title="Tick every card of this set that is on the page">Tick all</button></div></div><div class="cards-grid"></div>`;
  block.querySelector('.set-name-en').textContent = nameText;
  if (symSrc) {
    const sym = document.createElement('img');
    sym.className = 'set-symbol';
    sym.alt = '';
    sym.src = symSrc;
    sym.addEventListener('error', () => {
      sym.style.display = 'none';
    });
    block.querySelector('.set-head-left').prepend(sym);
  }
  return block;
}
/** "1/3" in a set's heading, and what its button would do. There is no room for the unit. */
function updCount(block, vis, done) {
  const e = block.querySelector('.set-count');
  e.textContent = `${done}/${vis}`;
  e.append(mkEl('span', 'sr-only', ` ${unit()}s owned`));
  block.querySelector('.set-select-btn').textContent = hasLeft(block, '.card[data-id]:not(.tile-out)') ? 'Tick all' : 'Untick all';
}

// ── BUILD SETS MAP ────────────────────────────────────────────────────────────
// Cards are TCGdex-shaped (providers/tcgdex.js getCards): { id, name, species, image,
// localId, variants }; mirror-model.cardPlace says which set a card belongs to.
function buildSetsMap(enCards, setNamesAll, setMeta = { dates: {}, symbols: {} }) {
  const map = new Map();
  for (const card of enCards) {
    const place = cardPlace(card);
    if (!place) continue;
    const { series, setId, localId } = place;

    if (!map.has(setId)) {
      const enName = (setNamesAll['en'] || {})[setId] || setId;
      const namesByBadge = {};
      for (const lang of LANGUAGES) {
        namesByBadge[lang.badge] = (setNamesAll[lang.code] || {})[setId] || enName;
      }
      for (const pl of TILE_LANGS.placeholder) namesByBadge[pl.badge] = enName;
      namesByBadge['JP'] = enName;
      map.set(setId, {
        setId,
        series,
        enName,
        releaseDate: setMeta.dates[setId] || '1999/01/01',
        namesByBadge,
        symSrc: setMeta.symbols[setId] || tcgdexSymbolUrl(series, setId),
        langsOf: localId => LANGUAGES.filter(l => hasTile(l, setId, localId, setNamesAll, state.checked)),
        cards: [],
      });
    }
    map.get(setId).cards.push({
      localId,
      series,
      setId,
      // name = the card's real printed name (shown, and grouped on);
      // species = the Pokémon it was matched for (keys state.nativeNames). Providers
      // that don't distinguish the two fall back to name.
      name: card.name,
      species: card.species || card.name,
      // Checklist id, TCGdex format ("sv05-163").
      id: `${setId}-${localId}`,
      cameo: card.cameo || null, // whose set it is in, when only for being in the picture
      variants: card.variants || null, // api/variants.js shape: five flags (+ prints, inferred)
    });
  }
  return map;
}

/** Fill a set's grid. `addCard(grid, card)` adds the card's tiles and says how many. */
function fillSet(block, cards, gm, addCard) {
  const grid = block.querySelector('.cards-grid');
  const count = cards.reduce((n, c) => n + addCard(grid, c), 0);
  setGridHeight(grid, gm);
  return count;
}
function setGridHeight(grid, { linePx, ...gm }) {
  const shown = [...grid.children].filter(t => !t.classList.contains('tile-out'));
  // A card of the list is as high as its versions; the measured one has a single version.
  const lines = state.listView ? shown.reduce((n, t) => n + t.querySelectorAll('.prow').length - 1, 0) : 0;
  grid.style.setProperty('--cv-h', estimateGridHeight({ cards: shown.length, ...gm }) + lines * linePx + 'px');
}

/**
 * Add one card's tile, or in Split one tile for each of its prints.
 * @param {object} c {cardId, name, native, names, setName, localId, badge, color, symSrc}
 * @param {{lo:(string|null)[], hi:(string|null)[]}} art image sources, best first
 * @param {{variants?:object, list?:object[]}} [prints] the card's prints, when they are known
 * @returns {number} tiles added
 */
function addTiles(grid, c, art, { variants = null, list = [] } = {}) {
  const tracks = tracksPrints(list);
  state._meta.set(c.cardId, {
    name: { en: c.name, native: c.native },
    setName: c.setName,
    num: `#${c.localId}`,
    lang: c.badge,
    langColor: c.color,
    symSrc: c.symSrc,
    cameo: c.cameo,
    variants,
    ...imgMeta(art.lo, art.hi),
    ...(tracks ? { printList: list, printKeys: list.map(p => p.key) } : {}),
  });
  const add = extra => {
    // Preview and print read imgOk: the URL a tile has already seen working.
    const pic = mkArt(c, art.lo, src => {
      const m = state._meta.get(c.cardId);
      if (m) m.imgOk = src;
    });
    const tile = mkTile({
      ...c,
      art: pic,
      variants,
      label: c.name,
      labelTitle: c.names,
      list: state.listView,
      opens: versionsStacked(),
      ...extra,
    });
    syncTile(tile, book);
    tickView.place(tile);
    grid.appendChild(tile);
    return tile;
  };
  if (!tracks || state.printView === 'off') {
    add();
    return 1;
  }
  if (!versionsSplit()) {
    add({ chips: list });
    return 1;
  }
  const tiles = list.map(print => add({ print }));
  tiles[0].dataset.pc = '1'; // stands for the card where cards are counted (countTicks)
  return tiles.length;
}

/** The tiles of one English-numbered card: one for each shown language it was printed in. */
function addMirrorTiles(grid, card, si) {
  // Names in other languages go by species, not by the printed name ("Seedot & Nuzleaf-GX").
  const species = card.species || card.name;
  const prints = { variants: card.variants, list: printsOf(card.variants) };
  const names = [...new Set([card.name, ...['JP', 'TW', 'KR'].map(b => state.nativeNames[b]?.[species]).filter(Boolean)])].join(' · ');
  const tileOf = lang => ({
    cardId: mirrorTileId(lang, card.id),
    name: card.name,
    names,
    native: state.nativeNames[lang.badge]?.[species] || null,
    setName: si.enName,
    localId: card.localId,
    badge: lang.badge,
    color: lang.color,
    symSrc: si.symSrc,
    cameo: card.cameo,
  });
  const langs = shownLangs(si.langsOf(card.localId));
  let n = 0;
  for (const lang of langs.filter(l => TILE_LANGS.art.includes(l))) n += addTiles(grid, tileOf(lang), mirrorArt(lang, card), prints);
  // KR and SC: no scans to ask for, and no print data (mirror-model.js)
  for (const lang of langs.filter(l => TILE_LANGS.placeholder.includes(l))) n += addTiles(grid, tileOf(lang), { lo: [], hi: [] });
  return n;
}

/** A card's scans in one language: TCGdex's own, the stand-in language's, then our copy. */
function mirrorArt(lang, card) {
  const own = tcgdexCardBase(lang.code, card.series, card.setId, card.localId);
  const standIn = state.standInArt ? standInBase(lang.code, card.series, card.setId, card.localId, { enId: true }) : null;
  const enKey = hostedEnKey(lang.code, card.setId, card.localId, state.standInArt);
  const at = size => [`${own}/${size}.webp`, standIn && `${standIn}/${size}.webp`, enKey && localImage(enKey, size)];
  return { lo: at('low'), hi: at('high') };
}

/** One set of English-numbered cards, not yet in the page; null without a shown language. */
function mkMirrorSet(si, date, gm) {
  const names = [...new Set(BADGE_ORDER.filter(b => state.activeLangs.has(b) && si.namesByBadge[b]).map(b => si.namesByBadge[b]))];
  const block = mkSetBlock(si.enName, names.join(' | '), si.symSrc, 'c-green');
  block.dataset.releaseDate = date; // where the Japanese sets go in between
  return fillSet(
    block,
    inNumberOrder(si.cards, c => c.localId),
    gm,
    (grid, c) => addMirrorTiles(grid, c, si),
  )
    ? block
    : null;
}

function renderBySet(enCards, setNamesAll, container, setMeta = { dates: {}, symbols: {} }) {
  if (!enCards.length) return;

  const setsMap = buildSetsMap(enCards, setNamesAll, setMeta);
  const gm = gridMetrics(container);
  // Group by ERA for display: the set's TCGdex series from sets.json, not the CDN
  // segment, which is a guess for cards listed without art (see era-model.js eraKey).
  const names = seriesNames(setMeta.series);
  const bySeries = new Map();
  setsMap.forEach(si => {
    const key = eraKey(si.setId, si.series, setMeta.setSeries, names);
    if (!bySeries.has(key)) bySeries.set(key, []);
    bySeries.get(key).push(si);
  });

  // Notices on the languages with gaps go to the BELL ONLY — recordNotice, not mkBanner.
  //
  // "Some KR cards can be missing" is a standing fact about the data, not an
  // event: it was true before you opened the page and will be true after. As an in-flow
  // banner it would be a permanent strip above the sets on every render, saying the same
  // thing every time. The notification log is the right home for a message you read
  // once and go back to when you wonder where the KR cards are.
  noteMirrorLangs();

  // Sort eras and sets by release date (data/sets.json, or TCGdex live)
  function relDate(si) {
    return new Date(si.releaseDate || '1999/01/01').getTime();
  }

  const eraEntries = [...bySeries.entries()].sort((a, b) => {
    const aDate = Math.min(...a[1].map(relDate));
    const bDate = Math.min(...b[1].map(relDate));
    return newestFirst() ? bDate - aDate : aDate - bDate;
  });

  eraEntries.forEach(([series, sets]) => {
    const sortedSets = [...sets].sort((a, b) => {
      const diff = relDate(a) - relDate(b);
      return newestFirst() ? -diff : diff;
    });

    // Build the whole era detached, then attach it in one go (flushed below).
    const frag = document.createDocumentFragment();
    mkEra(frag, eraLabel(series, names), series);
    sortedSets.forEach(si => {
      try {
        frag.append(...[mkMirrorSet(si, relDate(si), gm)].filter(Boolean));
      } catch (setErr) {
        console.error('Error rendering set', si.setId, ':', setErr);
      }
    });
    // One flush per era, not one append per card. mkSetBlock no longer attaches
    // the block itself, so the visible blocks are laid out once instead of being
    // re-laid-out as their 33–3000 cards streamed into the live document.
    container.appendChild(frag);
  });
}

// ── LANGUAGES ─────────────────────────────────────────────────────────────────
// Which languages the set has is chosen where the set is changed (mset-picker.js).

// NEVER query the bare .filter-pill class document-wide. It is a shared STYLE class, also
// worn by My binder's popup languages (#tms-popup-toolbar), so an unscoped
// repaint from Master's state makes those lie (tests/pill-scope.test.mjs).

/**
 * Recount every tile: the header totals, each set's own count and its side-panel row.
 * A set or era the view leaves nothing of is hidden here; the totals still count it.
 */
function countTicks() {
  const container = document.getElementById('dyn');
  statTotal = 0;
  statDone = 0;
  statUnnamed = 0;
  statShown = 0;
  let era = null,
    eraSets = 0;
  const closeEra = () => era?.classList.toggle('era-hidden', !eraSets); // a heading over nothing
  for (const node of container.children) {
    if (node.classList.contains('era-label')) {
      closeEra();
      era = node;
      eraSets = 0;
      continue;
    }
    if (!node.classList.contains('set-block')) continue; // banners
    let vis = 0,
      done = 0;
    const shown = new Set();
    for (const tile of node.querySelectorAll('.card')) {
      const [all, have] = tilePrints(tile),
        cardId = cardIdOf(tile);
      vis += all;
      done += have;
      if (!tile.classList.contains('tile-out')) shown.add(cardId);
      if ((!tile.dataset.print || tile.dataset.pc) && isUnnamed(cardId)) statUnnamed++;
    }
    statTotal += vis;
    statDone += done;
    blockTallies.set(node, { vis, done });
    updCount(node, vis, done);
    setNavSync(node, vis, done);
    node.classList.toggle('set-out', !shown.size);
    if (shown.size) eraSets++;
    statShown += shown.size;
  }
  closeEra();
  setNavFilter();
  syncEmptyNotice(container);
  renderStats();
}

// No language chosen, none with a card, or a view with nothing in it is a blank page: say
// why. Inside #dyn, so it goes with the grid.
const emptyView = {
  owned: 'You have none of these cards yet.',
  missing: 'Nothing is missing: you have every card here.',
  unnamed: 'Every card you have has a version.',
};
function syncEmptyNotice(container) {
  document.getElementById('ms-empty')?.remove();
  if (!painted || asianPending || statShown) return;
  const note = document.createElement('div');
  note.id = 'ms-empty';
  note.className = 'empty-note';
  if (statTotal && tools.filtering) note.textContent = 'No card fits these filters.';
  else if (statTotal) note.textContent = emptyView[tickView.view];
  else if (!state.pokemonList.length && !state.msParts.length) {
    // On a phone the other + Add is inside Filters.
    const add = mkEl('button', 'poke-add-btn', '+ Add');
    add.type = 'button';
    add.addEventListener('click', openMsetPicker);
    note.append(mkEl('p', '', 'This master set is empty.'), add);
  } else if (!state.activeLangs.size) note.textContent = 'This master set has no language. Choose one under ••• → Pokémon and languages.';
  else
    note.textContent = state.pokemonList.length
      ? 'No cards in these languages. Choose others under ••• → Pokémon and languages.'
      : 'No cards in these languages. Illustrators and themes have no Asian cards.';
  container.appendChild(note);
}

// ── CACHE ─────────────────────────────────────────────────────────────────────
// The cache age is NOT in the button label, where it would go stale ("5m ago" hours
// later). The "Loaded from cache" message carries the age; the tooltip the exact time.
function updRefreshBtn(ts) {
  const btn = document.getElementById('btn-refresh');
  if (!btn) return;
  btn.disabled = false;
  btn.textContent = CHECK_NEW;
  btn.title = ts ? `Last time: ${new Date(ts).toLocaleString()}` : '';
}

/** The button in Settings, and what the messages call it. */
const CHECK_NEW = 'Check for new cards';

// ── FETCH ─────────────────────────────────────────────────────────────────────
//
// Sources:
//   EN card list → router (data/ snapshot → live TCGdex)
//   JP card list → api/jp-source.js (PokéWallet catalogue → Bulbapedia); ids are
//                  api/jp-model.js's stable `JP_{set}_{number}`, the same in TMS
//   TW, TH, ID, KR and SC → api/asian-source.js; ids as in Sets
//   Images: TCGdex CDN for EN and the other TCGdex languages, then a hosted English scan
//   (card-image-model.js, rule 4); JP from the Limitless
//   CDN → hosted copy (img/) → placeholder.

function addJpTile(grid, { enName, cardName, jpnum, numKey, id, setKey, variants }, si) {
  // Limitless first; then our own copy, which exists only where Limitless has no scan
  // (api/local-images.js). Limitless has one size, so both lists start with it.
  const limitless = jpnum ? limitlessJpUrl(si.code, jpnum) : null;
  const imgKey = jpImageKeyFor(setKey, numKey),
    native = state.nativeNames.JP?.[enName] || null;
  return addTiles(
    grid,
    {
      cardId: id,
      name: cardName || enName,
      native,
      names: [cardName || enName, native].filter(Boolean).join(' · '),
      setName: si.bulbaName,
      localId: jpnum ? jpnum.split('/')[0] : '—', // WotC and early DP cards print no number at all
      badge: JP_LANG.badge,
      color: JP_LANG.color,
      symSrc: si.sym,
    },
    { lo: [limitless, localImage(imgKey, 'low')], hi: [limitless, localImage(imgKey, 'high')] },
    { variants, list: printsOf(variants) },
  );
}

/** The element a Japanese set goes in front of: by date within its era; null = at the end. */
function placeInEra(container, si) {
  const date = new Date(si.date).getTime();
  let at = container.querySelector(`.era-label[data-series="${si.era}"]`)?.nextElementSibling || null;
  while (at && !at.classList.contains('era-label')) {
    const other = parseInt(at.dataset.releaseDate || '0', 10);
    if (at.classList.contains('set-block') && (newestFirst() ? other < date : other > date)) return at;
    at = at.nextElementSibling;
  }
  return at;
}

/** The Japanese cards by set, in the page's sort order: [{bulbaName, code, era, date, sym, cards}]. */
function jpSetsInOrder(jp) {
  const bySet = new Map();
  for (const r of jp.rows) {
    const meta = jp.sets.get(r.setKey);
    if (!meta) continue;
    if (!bySet.has(r.setKey))
      bySet.set(r.setKey, { bulbaName: meta.name, code: meta.limitless, era: meta.era, date: meta.date, sym: meta.sym, cards: [] });
    const { id, setKey, numKey, variants } = r;
    bySet.get(setKey).cards.push({ enName: r.pokemonName, cardName: r.cardName, jpnum: r.number || '', numKey, id, setKey, variants });
  }
  // A set with no known date (many of the oldest) goes last either way, by name.
  const when = d => (d ? new Date(d).getTime() : NaN);
  return [...bySet.values()].sort((a, b) => {
    const x = when(a.date),
      y = when(b.date);
    if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) - Number.isNaN(y) || a.bulbaName.localeCompare(b.bulbaName);
    return newestFirst() ? y - x : x - y;
  });
}

const noteJpFailed = () =>
  recordNotice("Couldn't load the Japanese cards. To retry: reload the page.", 'banner-amber', { once: 'jp-failed' });

let jpGap = false; // the Japanese cards on the page lack their versions: the file did not load

async function fetchAndInjectJPCards(container, isCurrent) {
  // The PokéWallet catalogue, else Bulbapedia; the ids are api/jp-model.js's stable ones.
  // The list of hosted scans must be in hand before a tile picks its image. It never
  // rejects: a missing file is an empty list.
  const [jp] = await Promise.all([getJpCards(state.pokemonList, { keep: state.checked }), loadImageIndex()]);
  if (!isCurrent()) return;
  if (jp.failed) noteJpFailed();
  jpGap = !!jp.noVersions;
  noteVersions(`master ${state.msId} jp`, jpGap ? ['the Japanese cards'] : []);

  const sets = jpSetsInOrder(jp);
  if (!sets.length) return;

  // Filled first and attached last, so the page is laid out once.
  const gm = gridMetrics(container);
  for (const si of sets) {
    const block = mkSetBlock(si.bulbaName, si.bulbaName, escapeUrl(si.sym), 'c-orange');
    if (si.date) block.dataset.date = new Date(si.date).getTime();
    fillSet(
      block,
      inNumberOrder(si.cards, c => c.jpnum),
      gm,
      (grid, c) => addJpTile(grid, c, si),
    );
    container.insertBefore(block, placeInEra(container, si));
  }

  gridChanged(container);
}
// The era a set belongs to is that of the English sets of its time. TCGdex files the Asian
// sets under series of their own: S, SV and SM.
const ASIAN_ERAS = { S: 'swsh' };

/** The Asian cards by set, in the page's sort order; TW, TH and ID share most sets. */
function asianSetsInOrder(cards) {
  const bySet = new Map();
  for (const c of cards) {
    if (!bySet.has(c.setId)) {
      const era = ASIAN_ERAS[c.serie] || String(c.serie || '').toLowerCase();
      bySet.set(c.setId, { id: c.setId, era, date: c.date, sym: c.symbol, names: new Set(), cards: [] });
    }
    const set = bySet.get(c.setId);
    set.names.add(c.setName);
    set.cards.push(c);
  }
  return [...bySet.values()].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date === newestFirst() ? 1 : -1));
}

function addAsianTile(grid, c) {
  const native = c.name === c.species ? null : c.name;
  const shown = { cardId: c.id, name: c.species, native, names: [c.species, native].filter(Boolean).join(' · ') };
  return addTiles(
    grid,
    { ...shown, setName: c.setName, localId: c.localId, badge: c.badge, color: c.color, symSrc: c.symbol },
    asianArt(c, state.standInArt),
  );
}

/** The cards of the Chinese, Korean, Thai and Indonesian sets, in the languages shown. */
async function injectAsianCards(container, isCurrent) {
  const { cards, failed } = await getAsianCards(
    state.pokemonList,
    shownLangs(ASIAN_LANGS).map(l => l.badge),
  );
  if (!isCurrent()) return;
  if (failed.length)
    recordNotice(`Couldn't load the ${failed.join(', ')} cards. To retry: reload the page.`, 'banner-amber', { once: 'asian-failed' });
  if (!cards.length) return;
  const gm = gridMetrics(container);
  for (const si of asianSetsInOrder(cards)) {
    // The set's code is the same in every language, and printed on the card.
    const name = `${[...si.names].join(' | ')} (${si.id})`;
    const block = mkSetBlock(name, name, si.sym, 'c-green');
    block.dataset.releaseDate = new Date(si.date).getTime() || 0;
    fillSet(
      block,
      inNumberOrder(si.cards, c => c.localId),
      gm,
      addAsianTile,
    );
    container.insertBefore(block, placeInEra(container, si));
  }
  gridChanged(container);
}

/** The set's cards and the expansions they are in, or null when a newer load has started. */
async function fetchMasterData(forceRefresh, isCurrent) {
  const res = await router.getMasterCards({ pokes: state.pokemonList, parts: state.msParts, cameos: state.msCameos }, { forceRefresh });
  if (!isCurrent()) return null;
  // The set ids of the fetched cards ("sv05"), so getSetMeta can look up exactly their dates.
  const setIds = [
    ...new Set(
      res.cards
        .map(c => (c && typeof c.id === 'string' && c.id.includes('-') ? c.id.slice(0, c.id.lastIndexOf('-')) : null))
        .filter(Boolean),
    ),
  ];
  const meta = await router.getSetMeta({ forceRefresh, setIds });
  if (!isCurrent()) return null;
  return {
    cards: res.cards,
    source: res.source,
    missing: res.missing || [],
    noVersions: res.noVersions || [],
    setNamesAll: meta.names,
    setMeta: { dates: meta.dates || {}, symbols: meta.symbols || {}, setSeries: meta.setSeries || {}, series: meta.series || {} },
  };
}

/** Record what a fetch brought. @param {object|null} before the list it replaces, after a Refresh */
function noteFetched({ cards, missing, noVersions }, before) {
  noteVersions(`master ${state.msId}`, noVersions);
  if (before) {
    const added = detectNew(before.cards, cards),
      names = [...new Set(added.map(c => c.name))];
    if (added.length)
      recordNotice(`🆕 <strong>${added.length} new card(s) found</strong>: ${names.map(escapeHtml).join(', ')}`, 'banner-new');
    else recordNotice('No new cards since last check.', 'banner-green');
  }
  const once = `src-partial ${state.msId}`;
  withdraw(once);
  if (missing.length)
    recordNotice(
      `Couldn't load ${escapeHtml(missing.join(', '))} (TCGdex unavailable). To retry: Settings, ${CHECK_NEW}.`,
      'banner-amber',
      { once },
    );
}

/** The list there was is still on the page. */
const noteKept = () => recordNotice("Couldn't check for new cards (TCGdex unavailable). Your list is as it was.", 'banner-amber');

function showLoadError(container, err) {
  const msg = `Failed: ${err.message} `;
  const body = mkBanner(container, '', 'banner-error').querySelector('.banner-body');
  body.textContent = msg; // text: the message is not ours to trust as HTML
  recordNotice(msg, 'banner-error'); // mkBanner itself records nothing
  const retry = document.createElement('button');
  retry.id = 'retry-btn';
  retry.className = 'banner-retry-btn';
  retry.textContent = '↺ Retry';
  retry.addEventListener('click', () => doRefresh());
  body.appendChild(retry);
}

function setRefreshBusy() {
  const btn = document.getElementById('btn-refresh');
  if (!btn) return;
  btn.disabled = true;
  btn.textContent = 'Loading…';
}

/** Load the open set and draw it. A saved list is used for a day; an older one when loading fails. */
async function buildAll() {
  const run = ++loadRun,
    isCurrent = () => run === loadRun;
  const container = clearGrid();
  tools.show(null);
  painted = null;
  asianPending = false;
  resetCollapse(); // a new list starts open; the same list drawn again keeps its state

  // The ONLY two in-flow banners are this one and the failure banner in the catch below
  // (see mkBanner). Everything else buildAll reports — loaded from cache, N new cards,
  // partial results, the placeholder-language notes — is status, so it goes to Messages
  // rather than pushing the grid down.
  const loadBanner = mkBanner(container, 'Loading…', 'banner-load');
  setRefreshBusy();

  loadImageIndex(); // alongside the cards; awaited before they render
  try {
    const cached = loadCache();
    // A cache saved before setMeta carried setSeries would put its sets back under the
    // guessed CDN segments (raw "cel", "2024sv" headings), so it is refetched instead.
    const fresh = !cached || Date.now() - cached.ts > CACHE_TTL || !cached.setMeta?.setSeries;
    let data = cached;
    if (!fresh) {
      loadBanner.remove();
      // BELL, not a banner — see the note above buildAll's loadBanner.
      recordNotice(`Loaded from cache (${cacheAge(cached.ts)}). To look again: Settings, ${CHECK_NEW}.`, 'banner-blue');
    } else {
      loadBanner.querySelector('.banner-body').textContent = 'Fetching cards, set names and translations…';
      data = await loadList(false, isCurrent, cached);
      if (!data) return;
      loadBanner.remove();
    }

    // The hosted scans must be known before a tile picks its image. Never rejects.
    await Promise.all([loadImageIndex(), loadOrder(state.msOrder)]);
    if (!isCurrent()) return;
    paintMaster(data);
    updRefreshBtn(loadCache()?.ts);
    if (!fresh) retryVersions();
  } catch (err) {
    if (!isCurrent()) return;
    console.error('[masterset] buildAll failed:', err);
    // Do NOT reuse loadBanner here. It has already been .remove()'d by the time most
    // failures happen — the cache path drops it at the top, and everything after
    // renderBySet runs with it detached — so writing the error into it would leave the
    // failure, and its Retry button, invisible.
    loadBanner?.remove();
    showLoadError(container, err);
    updRefreshBtn();
  }
}

/**
 * Fetch the open set's list, save it and say what it brought. `old` is what comes back instead
 * when the new one is not whole (api/refresh-model.js); without an `old` a failure throws.
 * @returns {Promise<object|null>} null when another load has started
 */
async function loadList(forceRefresh, isCurrent, old) {
  const got = await fetchMasterData(forceRefresh, isCurrent).catch(err => {
    if (!old) throw err;
    console.warn('[masterset] kept the list there was:', err.message);
    return null;
  });
  if (!isCurrent()) return null;
  const data = newerList(got, old);
  if (data === old) {
    noteKept();
    return old;
  }
  noteFetched(data, forceRefresh && old);
  // A list with Pokémon missing is not cached: a day's cache would hide them long
  // after TCGdex is back. One that only lacks versions is, with its gaps: the next visit
  // shows it at once and asks for them again (retryVersions).
  if (!data.missing.length) saveList(data);
  return data;
}

const saveList = ({ cards, setNamesAll, setMeta, source, noVersions }) => saveCache({ cards, setNamesAll, setMeta, source, noVersions });

let retrying = null; // the list retryVersions is busy with
const listNow = () => `${state.msId} ${listKey({ pokes: state.pokemonList, parts: state.msParts, cameos: state.msCameos })}`;

/** On every visit: when the list on the page lacks versions, ask again behind it, and draw it
 *  again when they come. */
async function retryVersions() {
  if (outdated) rerenderMaster();
  else if (jpGap) retryJpVersions();
  const shown = painted,
    run = loadRun,
    of = listNow();
  if (!shown || retrying === shown || !gapsOf(shown).length) return;
  retrying = shown;
  // It may be drawn again in another order meanwhile, but not be another list.
  const isCurrent = () => run === loadRun && painted === shown && listNow() === of;
  const got = await fetchMasterData(false, isCurrent).catch(() => null);
  if (retrying === shown) retrying = null;
  if (!isCurrent()) return;
  const data = got && !got.missing.length ? keepVersions(got, shown) : { ...shown, noVersions: gapsOf(shown) },
    more = countVersions(data.cards) > countVersions(shown.cards);
  noteVersions(`master ${state.msId}`, data.noVersions);
  if (!more && data.noVersions.length) return;
  saveList(data);
  if (more) replaceList(data);
  else painted = data;
}

async function retryJpVersions() {
  const shown = painted;
  if (shown && (await loadJpVersions()) && painted === shown && jpGap) keepPlace(SHOWN_TILES, rerenderMaster);
}

/** Cards in `newCards` whose id was not in `oldCards` — the Refresh notice's "N new". */
function detectNew(oldCards, newCards) {
  const old = new Set((oldCards || []).map(c => c.id));
  return newCards.filter(c => !old.has(c.id));
}

/** Put a newer list of the open set in place, with the page where it was. */
function replaceList(data) {
  painted = data;
  if (state.appMode === 'master' && state.msOpen) keepPlace(SHOWN_TILES, rerenderMaster);
  else outdated = true;
}

/** Inline-onclick target: look for new cards. The list on the page stays until they are there. */
async function doRefresh() {
  const shown = painted;
  resetHealth();
  if (!shown) return buildAll(); // nothing to keep: the first load failed
  const run = ++loadRun,
    of = listNow();
  const isCurrent = () => run === loadRun && listNow() === of;
  setRefreshBusy();
  const data = await loadList(true, isCurrent, shown);
  if (run !== loadRun) return; // the newer load has the button
  updRefreshBtn(loadCache()?.ts);
  if (!data || data === shown) return;
  if (sameCards(data, shown)) painted = data;
  else replaceList(data);
}
/** Inline-onclick target (Settings): the lists of your Master sets, and those of your binders. */
async function clearCache() {
  if (!(await ask.confirm({ title: 'Reload the card lists?', text: 'Your own lists and ticks stay.', act: 'Reload' }))) return;
  await historySettled();
  clearCardCache(); // removes all tcgData* keys
  removeTmsCache();
  clearImgFailures(); // forget which image URLs 404'd, so all are retried
  location.reload();
}

// ── PUBLIC API ────────────────────────────────────────────────────────────────
// main.js calls the renders directly and publishes the inline-onclick handlers on
// window (see main.js GLOBAL HANDLERS).
export { buildAll, retryVersions, syncSetParts, renderStats, rerenderMaster, clearCache, doRefresh, resetAll, selectAll };
