// =============================================================================
// ui/binder.js — one binder: the cards you chose, and a tick for each one you have.
//
// Two pages in #tms-app. The binder shows only chosen cards, and a click means "I have it".
// "+ Add cards" opens the Pokémon browser (tms.js), where a click chooses. What counts as
// owned is in binder-model.js. The other collections are never read or changed here.
//
// Only card ids are stored. A card whose Pokémon's list is gone gets a plain tile with its
// id at once, and its name and scan when the list has been found again (findLost).
// =============================================================================

import { state, binderPlace, binderTicks, rememberPlace, saveBinderSort, saveTmsOwned, settleTmsOwned, tmsOwnedKnown } from '../state.js';
import { binderName } from '../binders.js';
import { BADGE_ORDER } from '../config.js';
import { pokemonOfCards } from '../api/card-pokemon.js';
import { imgMeta } from '../api/img-cache.js';
import { loadImageIndex } from '../api/local-images.js';
import { binderPlaces, chosenKeys, groupCards, inBinderView, ownAll, placeStates, tickPlaces } from './binder-model.js';
import { ask, confirmUntick } from './ask.js';
import { button, el, tapWord } from './dom.js';
import { createListTools } from './list-tools.js';
import { sortCards } from './mset-model.js';
import { openPreview } from './preview.js';
import { applyCard, applyPrint, clearsPrints, printId, printOfKey, printsOf, soleVersion } from './prints-model.js';
import { markPrint, markUnset, sayOwned, syncPicks, syncPrints } from './prints-ui.js';
import { placeTotals } from './set-total-model.js';
import { createTickView } from './tick-view.js';
import {
  cardIdOf,
  langColor,
  mkArt,
  mkTile,
  onTiles,
  setChecked,
  tilesOfCard,
  versionsSplit,
  versionsStacked,
  markComplete,
} from './tile.js';
import {
  binderBook,
  binderLabel,
  chooseWithUndo,
  chosenBook,
  countBinder,
  fetchTmsCardsForPoke,
  ownedLists,
  renderTMS,
  rerenderTmsPopup,
  syncTmsTicks,
  tmsCard,
  tmsMeta,
  updateTmsPrintSelBtn,
} from './tms.js';
import { bulkTicks } from './undo.js';
import { keepPlace } from './versions-notice.js';

const app = () => document.getElementById('tms-app');
const byPrint = () => state.printView !== 'off';
/** What the binder counts now. */
const unit = () => (byPrint() ? 'version' : 'card');

let adding = false; // "Add cards" is open
let drawn = ''; // the places on the page, to see whether another tab changed them

// The rules for the lists as they are now. Worked out once after every change, not per tile.
let chosen = new Map(); // card id → the versions chosen for it, in every view
let keysOf = new Map(); // the same where versions are counted; empty in Just the card
let stateOf = () => 'missing';
function readLists() {
  chosen = chosenKeys(chosenBook);
  keysOf = byPrint() ? chosen : new Map();
  stateOf = placeStates(chosenBook, byPrint());
}
const onPage = () => state.appMode === 'tms' && state.bdOpen && !adding;
const placesOf = cardId => keysOf.get(cardId) || [null];
const statesOf = (cardId, key) => (key ? [key] : placesOf(cardId)).map(k => stateOf(cardId, k));

/** What you have, for tile.js, undo.js and tick-view.js. */
const book = {
  get cards() {
    return ownedLists.cards;
  },
  get prints() {
    return ownedLists.prints;
  },
  keysOf: placesOf,
  inView: (view, cardId, key) => statesOf(cardId, key).some(s => inBinderView(view, s, !key)),
};

function saveOwned(id = state.bdId) {
  saveTmsOwned(id);
  rememberPlace(binderPlace(id));
}

/** Many ticks at once, in one binder; the undo is for that one too. */
function bulkOwned(mutate, id = state.bdId) {
  const { cards, prints } = binderTicks(id).owned;
  bulkTicks({ binder: id, cards, prints }, binderLabel(id), () => saveOwned(id), mutate);
}

const tickView = createTickView(
  book,
  () => {
    tiles().forEach(tickView.place);
    syncGroups();
  },
  (tile, seen) => tools.fits(tile, seen),
);

/** Which version you have is not known: the cards the line above them counts. */
const unnamedCards = () => [...state.tmsIncluded].filter(id => statesOf(id).includes('unnamed')).length;

/** Open the binder on a view (Home's "Show missing cards"). */
export const showBinderView = view => tickView.set(view);

// ── THE CARDS ─────────────────────────────────────────────────────────────────

/** A chosen card no list has (yet): its id says the language, the set and the number. */
function plainCard(id) {
  const [, lang, setId, localId] = /^([^_]+)_(.*)[-_]([^-_]*)$/.exec(id) || [null, '?', id, '?'];
  return { id, pokeName: null, setId, setName: setId, localId, lang, langColor: langColor(lang), releaseDate: '' };
}

/** Every chosen card, with its data or as a plain card. */
function binderCards(ids = state.tmsIncluded) {
  return [...ids].map(id => {
    const { c, poke } = tmsCard(id);
    return c ? { ...c, pokeName: poke } : plainCard(id);
  });
}

/** What the preview, a tile and the print sheets show of a binder card. */
function metaOf(c) {
  if (c.pokeName) return tmsMeta(c, c.pokeName);
  const { setName, localId, lang } = c;
  return {
    name: { en: 'Unknown card', native: null },
    setName,
    num: `#${localId}`,
    lang,
    langColor: c.langColor,
    symSrc: null,
    ...imgMeta(),
  };
}

/** Is the page in an order of groups, by Pokémon or by set? Else its cards are in one list. */
const grouped = () => /^(poke|set)/.test(state.tmsSort);

/** @param {'poke'|'poke-'|'set'|'set-'} [sort] the page's own order, unless told */
function groups(sort = grouped() ? state.tmsSort : 'poke', chosen = state.tmsIncluded) {
  const dex = new Map(state.speciesCatalog.map(p => [p.name, p.dex])),
    back = sort.endsWith('-'),
    bySet = sort.startsWith('set');
  const way = back && !bySet ? -1 : 1;
  return groupCards(binderCards(chosen), {
    sort: bySet ? 'set' : 'poke',
    newestFirst: !(back && bySet),
    dexOf: n => (dex.get(n) ?? Infinity) * way,
    langs: BADGE_ORDER,
  });
}

const printOf = (c, key) => printsOf(c.variants).find(p => p.key === key) || printOfKey(key);

/**
 * For print.js: every place in the binder as a card to print, with `owned`.
 * @param {'poke'|'set'} [sort]
 */
export function binderMetas(sort) {
  readLists();
  return groups(sort).flatMap(g =>
    g.cards.flatMap(c => {
      const meta = metaOf(c);
      return placesOf(c.id).map(key => ({ ...meta, ...(key && { print: printOf(c, key) }), owned: stateOf(c.id, key) === 'owned' }));
    }),
  );
}

/** How many chosen cards have no data. */
export const cardsWithoutData = () => [...state.tmsIncluded].filter(id => !tmsCard(id).c).length;

/** The first cards you still miss, of those with data: [{name, num, src}], for Home, which counts cards. */
export async function nextInBinder(n, id) {
  await loadImageIndex();
  const { cards, owned } = binderTicks(id);
  return groups(undefined, cards)
    .flatMap(g => g.cards)
    .filter(c => c.pokeName && !owned.cards.has(c.id))
    .slice(0, n)
    .map(c => ({ name: c.pokeName, num: c.localId, src: metaOf(c).imgSources[0] || null }));
}

/** Pictures for a binder's tile, of cards you have first. @returns {Promise<string[]>} */
export async function binderFaces(id, n) {
  await loadImageIndex();
  const { cards, owned } = binderTicks(id);
  const out = [];
  for (const cardId of [...owned.cards, ...[...cards].filter(c => !owned.cards.has(c))]) {
    const { c, poke } = tmsCard(cardId),
      src = c && tmsMeta(c, poke).imgSources[0];
    if (src) out.push(src);
    if (out.length === n) break;
  }
  return out;
}

// ── TILES ─────────────────────────────────────────────────────────────────────

const tiles = () => [...app().querySelectorAll('.card[data-id]')];

/** The versions chosen for a card; undefined when it is there without saying which. */
const chosenPrints = c => chosen.get(c.id)?.map(k => printOf(c, k));

function mkCardTiles(c) {
  const meta = metaOf(c),
    byPoke = state.tmsSort.startsWith('poke'),
    prints = chosenPrints(c);
  const shown = {
    cardId: c.id,
    name: meta.name.en,
    native: meta.name.native,
    setName: c.setName,
    localId: c.localId,
    badge: c.lang,
    color: c.langColor,
    symSrc: meta.symSrc,
    label: byPoke || !c.pokeName ? c.setName : c.pokeName,
    under: grouped() || !c.pokeName ? null : c.setName,
    list: state.listView,
    versions: prints,
    opens: versionsStacked(),
  };
  const one = more => mkTile({ ...shown, art: mkArt(shown, meta.imgSources), variants: c.variants, ...more });
  return prints && versionsSplit() ? prints.map(print => one({ print })) : [one({ chips: byPrint() ? prints : undefined })];
}

/** Show on a tile what you have of it. */
function syncPlace(tile) {
  const cardId = cardIdOf(tile),
    states = statesOf(cardId, tile.dataset.print);
  const some = states.includes('owned'),
    unnamed = states.includes('unnamed');
  // Its picture is in colour when you have the card, also while its versions are not said.
  tile.classList.toggle('done', some || (unnamed && !tile.dataset.print));
  setChecked(tile, states.every(s => s === 'owned') ? 'true' : some ? 'mixed' : 'false');
  const own = tile.querySelector('.prow-card');
  if (own) markPrint(own, some);
  markUnset(tile, unnamed);
  // The one version of a card that is there without a choice is the card itself.
  syncPrints(tile, key => stateOf(cardId, keysOf.has(cardId) ? key : null) === 'owned');
  syncPicks(tile, key => book.prints.has(printId(cardId, key)));
  sayOwned(tile, some);
  markComplete(tile, some);
}

/** @param {boolean} undoable it clears more than what was clicked, so the bar offers it back */
function changeCard(tile, mutate, undoable) {
  if (undoable) bulkOwned(mutate);
  else mutate();
  readLists();
  tilesOfCard(tile).forEach(syncPlace);
  tickView.touched();
  saveOwned();
  renderStats();
}

/** Without a key it is about every chosen print of the card. `off`: only ever untick. */
function toggle(tile, cardId, key, off = false) {
  const keys = key ? [key] : placesOf(cardId);
  // By version also in Just the card, where the open card has a line for each.
  const has = key ? book.prints.has(printId(cardId, key)) : keys.every(k => stateOf(cardId, k) === 'owned');
  const on = !off && !has;
  changeCard(tile, () => tickPlaces(chosenBook, cardId, keys, on), !key && !on && clearsPrints(book.cards, book.prints, cardId));
}

/** cardId → the state of each of its places in a binder that need not be the open one. */
function statesOfBinder(id) {
  const lists = binderBook(id),
    keys = byPrint() ? chosenKeys(lists) : new Map(),
    at = placeStates(lists, byPrint());
  return cardId => (keys.get(cardId) || [null]).map(k => at(cardId, k));
}

/** For search: what you have of a card. @returns {'owned'|'some'|'missing'|null} null: not chosen */
export function binderCard(cardId, id) {
  if (!binderTicks(id).cards.has(cardId)) return null;
  const states = statesOfBinder(id)(cardId);
  return states.every(s => s === 'owned') ? 'owned' : states.every(s => s === 'missing') ? 'missing' : 'some';
}

/** The same tick as a click on its tile, from search. */
export function tickInBinder(cardId, id) {
  const on = binderCard(cardId, id) !== 'owned',
    lists = binderBook(id);
  const keys = (byPrint() && chosenKeys(lists).get(cardId)) || [null];
  bulkOwned(() => tickPlaces(lists, cardId, keys, on), id);
}

/** For search too: the chosen versions of a card and their ticks (search-ticks.js); null when there is one. */
export function binderVersions(cardId, id) {
  const keys = (byPrint() && chosenKeys(binderBook(id)).get(cardId)) || [];
  if (keys.length < 2) return null;
  const { c } = tmsCard(cardId),
    at = key => placeStates(binderBook(id), true)(cardId, key);
  return {
    prints: keys.map(k => (c ? printOf(c, k) : printOfKey(k))),
    sync(tile) {
      markUnset(tile, at(keys[0]) === 'unnamed');
      syncPrints(tile, key => at(key) === 'owned');
    },
    toggle(key, off) {
      const which = key ? [key] : keys,
        on = !off && !which.every(k => at(k) === 'owned');
      bulkOwned(() => tickPlaces(binderBook(id), cardId, which, on), id);
    },
  };
}

function preview(cardId, print, ticks) {
  const card = binderCards().find(c => c.id === cardId);
  if (card)
    openPreview(
      metaOf(card),
      { cardId, print, here: 'tms' },
      { label: `Remove from ${binderName(state.bdId)}`, run: () => takeOut(cardId, print) },
      ticks,
    );
}

function takeOut(cardId, key) {
  const { cards, prints } = chosenBook;
  chooseWithUndo(() => (key ? applyPrint(cards, prints, cardId, key, false, placesOf(cardId)) : applyCard(cards, prints, cardId, false)));
  syncBinder();
  // The tile the preview was opened from is gone, and the focus with it.
  if (document.activeElement === document.body) focusOnAdd();
}

/** What to tick in the open card: the versions you chose, or the card. */
function versionsOf(cardId) {
  const [card] = binderCards([cardId]);
  return { prints: chosenPrints(card) || [], sole: soleVersion(card.variants) };
}

function installTiles(root) {
  if (root.dataset.delegated) return;
  root.dataset.delegated = '1';
  onTiles(root, '.card[data-id]', { book, toggle, preview, versionsOf });
}

// ── THE PAGE ──────────────────────────────────────────────────────────────────

const focusOn = id => document.getElementById(id)?.focus({ preventScroll: true });
// There is one beside the binder's name, and one in an empty binder.
const focusOnAdd = () => [...document.querySelectorAll('.binder-add')].find(b => b.offsetParent)?.focus({ preventScroll: true });

function addButton(cls) {
  return button(`${cls} binder-add`, '+ Add cards', openAdd);
}

const howToTick = () => {
  if (state.listView) return 'Tick the cards you have.';
  return versionsStacked() ? `${tapWord()} a card to tick the versions you have.` : `${tapWord()} a card when you have it.`;
};

/** What to do first, while nothing is chosen. */
function emptyPanel() {
  const p = el('section', 'dash-panel binder-empty');
  const steps = el('ol');
  steps.append(el('li', '', 'Add the cards you want.'), el('li', '', howToTick()));
  p.append(el('h2', 'dash-continue-name', 'This binder is empty'), steps, addButton('btn-main'));
  return p;
}

/** For ticks from before the binder knew what you have. It goes when either button is pressed. */
function notice() {
  const n = state.tmsIncluded.size,
    box = el('section', 'dash-panel binder-notice');
  box.setAttribute('aria-label', 'What changed in this binder');
  const close = () => {
    settleTmsOwned();
    box.remove();
    focusOnAdd();
  };
  const all = () => {
    bulkOwned(() => ownAll(binderBook()));
    close();
    syncBinder();
  };
  const cards =
    n === 1
      ? 'Your card is still here. You can now tick it if you have it.'
      : `Your ${n} cards are still here. You can now tick the ones you have.`;
  box.append(el('p', '', cards));
  const row = el('div', 'binder-notice-acts');
  row.append(button('btn-main', 'Got it', close), button('btn-plain', n === 1 ? 'I have it' : 'I have all of them', all));
  box.append(row);
  return box;
}

function groupBlock(g) {
  const cards = g.cards.flatMap(mkCardTiles),
    // One tile stands beside its neighbours; a card with two of them has a row of its own.
    block = el('section', `binder-group${cards.length === 1 ? ' one' : ''}`),
    head = el('h2', 'binder-head');
  head.append(el('span', '', g.title), el('span', 'binder-count'));
  const grid = el('div', 'cards-grid');
  grid.append(...cards);
  block.append(head, grid);
  return block;
}

const placeList = () => JSON.stringify(binderPlaces(chosenBook, true).map(p => [p.cardId, p.key]));

const tools = createListTools({
  orders: [
    ['Pokédex', 'poke', 'poke-'],
    ['Card number', 'number', 'number-'],
    ['Set', 'set', 'set-'],
    ['Name', 'name', 'name-'],
    ['Price', 'price', 'price-'],
  ],
  order: () => state.tmsSort,
  setOrder(order) {
    state.tmsSort = order;
    saveBinderSort();
    draw();
  },
  resort: () => placeInOrder(),
  tiles: () => tiles(),
  view: () => tickView,
  refilter() {
    tiles().forEach(tickView.place);
    syncGroups();
  },
});

/** In an order of single cards: put the tiles on the page in it. */
function placeInOrder() {
  if (grouped()) return;
  const dates = new Map(binderCards().map(c => [c.id, c]));
  const cards = tiles().map(tile => {
    const c = dates.get(cardIdOf(tile));
    return { tile, name: c.pokeName || '', num: c.localId, date: Date.parse(c.releaseDate), price: tools.priceOfTile(tile) };
  });
  app()
    .querySelector('.cards-grid')
    ?.append(...sortCards(cards, state.tmsSort).map(c => c.tile));
}

/** The open binder, for the panel above its cards (list-tools.js). */
function pricedBinder() {
  const cards = binderCards();
  const places = () =>
    binderPlaces(chosenBook, byPrint()).map(({ cardId: id, key, state: is }) => {
      const wanted = chosen.get(id) || [];
      const named = key ? [] : wanted.filter(k => book.prints.has(printId(id, k)));
      return { id, keys: key ? [key] : wanted, owned: is === 'owned', unnamed: is === 'unnamed', named };
    });
  return {
    id: state.bdId,
    name: binderName(state.bdId),
    cards: cards.map(c => ({ id: c.id, keys: [] })),
    count() {
      const { owned, total } = countBinder();
      return { have: owned, total, unit: unit(), unnamed: unnamedCards() };
    },
    ofCards: () => ({
      have: cards.filter(c => tickView.isOwned(c.id)).length,
      total: cards.length,
      partly: cards.filter(c => tickView.isPartly(c.id)).length,
    }),
    byPlace: true,
    missing: () => places().filter(p => !p.owned),
    totals: prices => placeTotals(places(), prices),
    meta(id) {
      const card = cards.find(c => c.id === id);
      return card ? metaOf(card) : null;
    },
  };
}

/** Draw the binder. */
function draw() {
  const root = app(),
    any = state.tmsIncluded.size > 0;
  readLists();
  drawn = placeList();
  showViewSwitch(any);
  installTiles(root);
  if (!any) {
    tools.show(null);
    root.replaceChildren(emptyPanel());
    updateTmsPrintSelBtn();
    return;
  }
  const line = el('p', 'binder-line', howToTick());
  const list = el('div', 'binder-groups');
  tools.begin(state.bdId);
  list.append(...(grouped() ? groups() : [{ title: 'All cards', cards: groups().flatMap(g => g.cards) }]).map(groupBlock));
  root.replaceChildren(tools.el, ...(tmsOwnedKnown() ? [] : [notice()]), line, lostNote(), list);
  tiles().forEach(t => {
    syncPlace(t);
    tickView.place(t);
  });
  tools.show(pricedBinder());
  placeInOrder();
  renderStats();
  syncGroups();
  findLost();
}

/** The count in the panel, in the switch and at each heading. */
function renderStats() {
  const { owned, total } = countBinder();
  tools.sync();
  tickView.count({ have: owned, total });
  for (const block of app().querySelectorAll('.binder-group')) {
    const ids = new Set([...block.querySelectorAll('.card[data-id]')].map(cardIdOf));
    const states = [...ids].flatMap(id => statesOf(id));
    const out = block.querySelector('.binder-count');
    out.textContent = `${states.filter(s => s === 'owned').length}/${states.length}`;
    out.append(el('span', 'sr-only', ` ${unit()}s owned`)); // no room for it, as in Master sets
  }
  updateTmsPrintSelBtn();
}

const emptyView = {
  owned: 'You have none of these cards yet.',
  missing: 'Nothing is missing: you have every card.',
  unnamed: 'Every card you have has a version.',
};

/** Leave out a heading without cards in this view, and say so when nothing is left. */
function syncGroups() {
  let any = false;
  for (const block of app().querySelectorAll('.binder-group')) {
    block.hidden = !block.querySelector('.card:not(.tile-out)');
    any ||= !block.hidden;
  }
  document.getElementById('binder-none')?.remove();
  if (any) return;
  const why = tools.filtering ? 'No card fits these filters.' : emptyView[tickView.view];
  const none = el('p', 'empty-note', why);
  none.id = 'binder-none';
  app().append(none);
}

/** The All / Missing / Owned switch belongs to the binder with cards in it, not to Add cards. */
function showViewSwitch(on) {
  const slot = document.getElementById('tms-view');
  if (!slot.firstChild) slot.append(tickView.el);
  document.getElementById('tms-filter').append(tools.button);
  document.body.classList.toggle('binder-open', on);
}

// ── CARDS WITHOUT DATA ────────────────────────────────────────────────────────

const LOAD_AT_ONCE = 4;
const looked = new Set(); // ids that no list has, so they are not looked for again
let lost = null; // null | 'busy' | 'failed'

function lostNote() {
  const note = el('p', 'binder-lost');
  note.setAttribute('role', 'status');
  note.hidden = !lost;
  if (lost === 'busy') note.textContent = 'Loading the names and scans of some cards…';
  if (lost === 'failed') {
    note.append('The names and scans of some cards could not be loaded. Your ticks are fine. ');
    note.append(
      button('dash-link', 'Try again', () => {
        lost = null;
        draw();
      }),
    );
  }
  return note;
}

/** Load the lists of these cards' Pokémon. @returns {Promise<boolean>} whether all of it worked */
async function loadLists(ids) {
  // The Pokémon is often still known, and only its list gone.
  const known = ids.map(id => state._tmsCardPokemon.get(id)).filter(Boolean);
  const unknown = ids.filter(id => !state._tmsCardPokemon.has(id));
  const { pokemon, failed } = await pokemonOfCards(unknown, state.speciesCatalog);
  const names = [...new Set([...known, ...pokemon.values()])];
  let ok = !failed;
  const load = async () => {
    for (let name = names.pop(); name; name = names.pop()) await fetchTmsCardsForPoke(name).catch(() => (ok = false));
  };
  await Promise.all(Array.from({ length: LOAD_AT_ONCE }, load));
  return ok;
}

/** Find the cards without data, then draw again. */
async function findLost() {
  const ids = [...state.tmsIncluded].filter(id => !tmsCard(id).c && !looked.has(id));
  if (!ids.length || lost) return;
  lost = 'busy';
  app().querySelector('.binder-lost')?.replaceWith(lostNote());
  const ok = await loadLists(ids).catch(e => {
    console.warn('[binder] card lists failed:', e.message);
    return false;
  });
  if (ok) ids.forEach(id => looked.add(id));
  lost = ok ? null : 'failed';
  if (onPage()) draw();
}

let retrying = false;

/** The lists of these cards that lack versions are asked for again on every visit, behind the page. */
async function retryVersions() {
  const before = state.tmsNoVersions.size;
  const ids = [...state.tmsIncluded].filter(id => state.tmsNoVersions.has(state._tmsCardPokemon.get(id)));
  if (!ids.length || retrying) return;
  retrying = true;
  await loadLists(ids).catch(() => {});
  retrying = false;
  if (state.tmsNoVersions.size < before && onPage()) keepPlace('#tms-app .card[data-id]', draw);
}

// ── ENTRY POINTS ──────────────────────────────────────────────────────────────

const INDEX_WAIT_MS = 1000; // the list of scans we host; without it those show a placeholder
let indexAsked = false;

/** Show the binder. main.js calls it on every visit. @returns {Promise<void>|undefined} */
export function renderBinder() {
  adding = false;
  document.body.classList.remove('binder-adding');
  if (lost === 'failed') lost = null;
  retryVersions();
  if (indexAsked) {
    draw();
    return;
  }
  indexAsked = true;
  return Promise.race([loadImageIndex(), new Promise(r => setTimeout(r, INDEX_WAIT_MS))]).then(() => {
    if (onPage()) draw();
  });
}

/** Inline-onclick target too. */
export function openAdd() {
  adding = true;
  document.body.classList.add('binder-adding');
  showViewSwitch(false);
  renderTMS(() => {
    renderBinder();
    window.scrollTo(0, 0);
    focusOnAdd();
  });
  window.scrollTo(0, 0);
  // On a phone the keyboard would cover half of the page.
  if (window.matchMedia('(hover: none)').matches) focusOn('binder-back');
  else document.querySelector('.tms-search')?.focus({ preventScroll: true });
}

/** Repaint after an undo, a clear or another tab changed the lists. */
export function syncBinder() {
  if (adding) {
    syncTmsTicks();
    return;
  }
  if (placeList() !== drawn || !state.tmsIncluded.size) {
    draw();
    return;
  }
  readLists();
  const all = tiles();
  all.forEach(syncPlace);
  if (tickView.view !== 'all') tickView.reveal(all);
  renderStats();
  syncGroups();
}

/** Repaint in the current print view (js/ui/printview.js). Entering the page draws it anyway. */
export function rerenderBinder() {
  if (state.appMode !== 'tms' || !state.bdOpen) return;
  if (adding) rerenderTmsPopup();
  else draw();
}

/** Inline-onclick target (More): nothing is owned any more; the chosen cards stay. */
export async function untickBinder() {
  const { owned } = countBinder(state.bdId, true);
  if (!state.tmsOwned.size) {
    ask.tell(`Nothing is ticked in “${binderName(state.bdId)}”`);
    return;
  }
  if (!(await confirmUntick(owned, binderName(state.bdId), 'They stay in the binder. '))) return;
  bulkOwned(() => {
    state.tmsOwned.clear();
    state.tmsOwnedPrints.clear();
  });
  syncBinder();
}

/** Inline-onclick target (More): no chosen cards, and so none owned. */
export async function resetTms() {
  if (!state.tmsIncluded.size) {
    ask.tell(`“${binderName(state.bdId)}” is empty`);
    return;
  }
  const sure = await ask.confirm({
    title: `Take all cards out of “${binderName(state.bdId)}”?`,
    text: 'Their ticks go too. You can undo this right after.',
    act: 'Take out all',
    danger: true,
  });
  if (!sure) return;
  chooseWithUndo(() => {
    for (const list of [state.tmsIncluded, state.tmsPrints, state.tmsOwned, state.tmsOwnedPrints]) list.clear();
  });
  syncBinder();
}
