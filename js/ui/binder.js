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

import {
  state,
  binderPlace,
  binderTicks,
  rememberPlace,
  removeTmsCache,
  saveBinderSort,
  saveTmsOwned,
  settleTmsOwned,
  tmsOwnedKnown,
} from '../state.js';
import { binderName } from '../binders.js';
import { BADGE_ORDER } from '../config.js';
import { pokemonOfCards } from '../api/card-pokemon.js';
import { imgMeta } from '../api/img-cache.js';
import { loadImageIndex } from '../api/local-images.js';
import { binderPlaces, chosenKeys, groupCards, inBinderView, ownAll, placeStates, tickPlaces } from './binder-model.js';
import { confirmUntick, el } from './dom.js';
import { openPreview } from './preview.js';
import { applyCard, applyPrint, printOfKey, printsOf, writeTicks } from './prints-model.js';
import { createTickView } from './tick-view.js';
import { cardIdOf, langColor, mkArt, mkTile, onTiles, tilesOfCard } from './tile.js';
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

const app = () => document.getElementById('tms-app');
const byPrint = () => state.printView !== 'off';

let adding = false; // "Add cards" is open
let drawn = ''; // the places on the page, to see whether another tab changed them

// The rules for the lists as they are now. Worked out once after every change, not per tile.
let keysOf = new Map();
let stateOf = () => 'missing';
function readLists() {
  keysOf = byPrint() ? chosenKeys(chosenBook) : new Map();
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
  inView: (view, cardId, key) => statesOf(cardId, key).some(s => inBinderView(view, s)),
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

const tickView = createTickView(book, () => {
  tiles().forEach(tickView.place);
  syncGroups();
});

/** Open the binder on a view (Home's "Show missing cards"). */
export const showBinderView = view => tickView.set(view);

// ── THE CARDS ─────────────────────────────────────────────────────────────────

/** A chosen card no list has (yet): its id says the language, the set and the number. */
function plainCard(id) {
  const [, lang, setId, localId] = /^([^_]+)_(.*)[-_]([^-_]*)$/.exec(id) || [null, '?', id, '?'];
  return { id, pokeName: null, setId, setName: setId, localId, lang, langColor: langColor(lang), releaseDate: '' };
}

/** Every chosen card, with its data or as a plain card. */
function binderCards(chosen = state.tmsIncluded) {
  return [...chosen].map(id => {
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

/** @param {'poke'|'set'} [sort] the page's own order, unless told */
function groups(sort = state.tmsBySet ? 'set' : 'poke', chosen = state.tmsIncluded) {
  const dex = new Map(state.speciesCatalog.map(p => [p.name, p.dex]));
  return groupCards(binderCards(chosen), { sort, newestFirst: state.sortDesc, dexOf: n => dex.get(n) ?? Infinity, langs: BADGE_ORDER });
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

/** The first cards you still miss, of those with data: [{name, num, src}], for Home. */
export async function nextInBinder(n, id) {
  await loadImageIndex();
  const statesIn = statesOfBinder(id);
  return groups(undefined, binderTicks(id).cards)
    .flatMap(g => g.cards)
    .filter(c => c.pokeName && statesIn(c.id).some(s => s !== 'owned'))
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

function mkCardTiles(c) {
  const meta = metaOf(c),
    prints = keysOf.get(c.id)?.map(k => printOf(c, k));
  const shown = {
    cardId: c.id,
    name: meta.name.en,
    native: meta.name.native,
    setName: c.setName,
    localId: c.localId,
    badge: c.lang,
    color: c.langColor,
    symSrc: meta.symSrc,
    label: state.tmsBySet && c.pokeName ? c.pokeName : c.setName,
  };
  const one = more => mkTile({ ...shown, art: mkArt(shown, meta.imgSources), variants: c.variants, ...more });
  return prints && state.printView === 'tiles' ? prints.map(print => one({ print })) : [one({ chips: prints })];
}

/** Show on a tile what you have of it. */
function syncPlace(tile) {
  const cardId = cardIdOf(tile),
    states = statesOf(cardId, tile.dataset.print);
  const some = states.includes('owned'),
    unnamed = states.includes('unnamed');
  tile.classList.toggle('done', some);
  tile.setAttribute('aria-checked', states.every(s => s === 'owned') ? 'true' : some ? 'mixed' : 'false');
  tile.classList.toggle('prints-unset', unnamed);
  if (unnamed) tile.title = 'You have this card. Tick the print you have.';
  else tile.removeAttribute('title');
  for (const chip of tile.querySelectorAll('.pchip')) {
    chip.setAttribute('aria-pressed', String(stateOf(cardId, chip.dataset.key) === 'owned'));
  }
}

function changeCard(tile, mutate) {
  mutate();
  readLists();
  tilesOfCard(tile).forEach(syncPlace);
  tickView.touched();
  saveOwned();
  renderStats();
}

/** A click on a card with several chosen prints is about all of them; its chips are for one. */
function toggle(tile, cardId, key) {
  const keys = key ? [key] : placesOf(cardId);
  const on = !keys.every(k => stateOf(cardId, k) === 'owned');
  changeCard(tile, () => tickPlaces(chosenBook, cardId, keys, on));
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

function preview(cardId, print) {
  const card = binderCards().find(c => c.id === cardId);
  if (card)
    openPreview(
      metaOf(card),
      { cardId, print, here: 'tms' },
      { label: `Remove from ${binderName(state.bdId)}`, run: () => takeOut(cardId, print) },
    );
}

function takeOut(cardId, key) {
  const { cards, prints } = chosenBook;
  chooseWithUndo(() => (key ? applyPrint(cards, prints, cardId, key, false, placesOf(cardId)) : applyCard(cards, prints, cardId, false)));
  syncBinder();
  // The tile the preview was opened from is gone, and the focus with it.
  if (document.activeElement === document.body) focusOn('binder-add');
}

function installTiles(root) {
  if (root.dataset.delegated) return;
  root.dataset.delegated = '1';
  const restore = (tile, cardId, ticks) => changeCard(tile, () => writeTicks(book.cards, book.prints, cardId, ticks));
  onTiles(root, '.card[data-id]', { book, toggle, restore, preview });
}

// ── THE PAGE ──────────────────────────────────────────────────────────────────

const focusOn = id => document.getElementById(id)?.focus({ preventScroll: true });

function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

const backButton = text => {
  const b = button('bar-btn', text, () => document.dispatchEvent(new CustomEvent('tcg:close-binder')));
  b.setAttribute('aria-label', 'All binders');
  return b;
};

/** On a phone, above the cards. */
function phoneTitle(...more) {
  const title = el('div', 'phone-title');
  title.append(backButton('‹ All'), ...more);
  return title;
}

function addButton(cls) {
  const b = button(cls, '+ Add cards', openAdd);
  b.id = 'binder-add';
  return b;
}

function sortSwitch() {
  const box = el('div', 'view-switch sort-switch');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Order of the cards');
  for (const [bySet, label] of [
    [false, 'By Pokémon'],
    [true, 'By set'],
  ]) {
    const b = button('view-opt', label, () => {
      if (state.tmsBySet === bySet) return;
      state.tmsBySet = bySet;
      saveBinderSort();
      draw();
      document.querySelector('.sort-switch .active')?.focus({ preventScroll: true });
    });
    const on = state.tmsBySet === bySet;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    box.append(b);
  }
  return box;
}

/** What to do first, while nothing is chosen. */
function emptyPanel() {
  const p = el('section', 'dash-panel binder-empty');
  const steps = el('ol');
  for (const [what, why] of [
    ['Add cards.', 'Choose the ones you want, once. They start grey: wanted, not in your binder yet.'],
    ['Click or tap a card when you have it.', 'It turns to colour and the count goes up.'],
  ]) {
    const li = el('li');
    li.append(el('strong', '', what), ` ${why}`);
    steps.append(li);
  }
  p.append(el('h2', 'dash-continue-name', 'Choose the cards you want in your binder'), steps, addButton('btn-main'));
  p.append(el('p', 'dash-note', 'Each binder keeps its own ticks. Your other binders, Sets and Master sets do not change.'));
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
    focusOn('binder-add');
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
  box.append(el('p', '', `${cards} Your earlier ticks meant “in my binder”, so nothing is marked as owned yet.`));
  const row = el('div', 'binder-notice-acts');
  row.append(button('btn-main', 'Got it', close), button('btn-plain', n === 1 ? 'I have it' : 'I have all of them', all));
  box.append(row);
  return box;
}

function groupBlock(g) {
  const block = el('section', `binder-group${g.cards.length === 1 ? ' one' : ''}`),
    head = el('h2', 'binder-head');
  head.append(el('span', '', g.title), el('span', 'binder-count'));
  const grid = el('div', 'cards-grid');
  for (const c of g.cards) grid.append(...mkCardTiles(c));
  block.append(head, grid);
  return block;
}

const placeList = () => JSON.stringify(binderPlaces(chosenBook, byPrint()).map(p => [p.cardId, p.key]));

function drawBar(any) {
  const bar = document.getElementById('tms-filter-bar');
  bar.replaceChildren(backButton('‹ All binders'), el('strong', '', binderName(state.bdId)));
  bar.classList.toggle('only-back', !any);
  if (!any) return;
  const track = el('div', 'dash-exp-track binder-track'),
    fill = el('div', 'dash-exp-fill');
  fill.id = 'binder-fill';
  track.append(fill);
  bar.append(addButton('bar-btn'), sortSwitch(), track);
}

/** Draw the binder. */
function draw() {
  const root = app(),
    any = state.tmsIncluded.size > 0;
  readLists();
  drawn = placeList();
  showViewSwitch(any);
  drawBar(any);
  installTiles(root);
  if (!any) {
    root.replaceChildren(phoneTitle(), emptyPanel());
    document.getElementById('stats').textContent = '';
    updateTmsPrintSelBtn();
    return;
  }
  const count = el('span', 'phone-title-count');
  count.id = 'binder-count';
  const title = phoneTitle(el('h2', '', binderName(state.bdId)), count);
  const line = el('p', 'binder-line');
  line.id = 'binder-line';
  const list = el('div', 'binder-groups');
  list.append(...groups().map(groupBlock));
  root.replaceChildren(title, ...(tmsOwnedKnown() ? [] : [notice()]), line, lostNote(), list);
  tiles().forEach(t => {
    syncPlace(t);
    tickView.place(t);
  });
  renderStats();
  syncGroups();
  findLost();
}

/** The count in the bar, in the line above the cards and at each heading. */
function renderStats() {
  const { owned, total } = countBinder();
  document.getElementById('stats').replaceChildren(`${owned}/${total}`, el('span', 'sr-only', ' cards'));
  document.getElementById('binder-count').textContent = `${owned}/${total}`;
  document.getElementById('binder-fill').style.width = `${(owned / total) * 100}%`;
  const what = keysOf.size ? 'cards and prints' : total === 1 ? 'card' : 'cards';
  document.getElementById('binder-line').textContent =
    `You have ${owned} of the ${total} ${what} you chose. Click or tap a card when you have it.`;
  tickView.count({ all: total, missing: total - owned, owned });
  for (const block of app().querySelectorAll('.binder-group')) {
    const ids = new Set([...block.querySelectorAll('.card[data-id]')].map(cardIdOf));
    const states = [...ids].flatMap(id => statesOf(id));
    block.querySelector('.binder-count').textContent = `${states.filter(s => s === 'owned').length}/${states.length}`;
  }
  updateTmsPrintSelBtn();
}

/** Leave out a heading without cards in this view, and say so when nothing is left. */
function syncGroups() {
  let any = false;
  for (const block of app().querySelectorAll('.binder-group')) {
    block.hidden = !block.querySelector('.card:not(.tile-out)');
    any ||= !block.hidden;
  }
  document.getElementById('binder-none')?.remove();
  if (any) return;
  const why = tickView.view === 'owned' ? 'You have none of these cards yet.' : 'Nothing is missing: you have every card.';
  const none = el('p', 'empty-note', why);
  none.id = 'binder-none';
  app().append(none);
}

/** The All / Missing / Owned switch belongs to the binder with cards in it, not to Add cards. */
function showViewSwitch(on) {
  const slot = document.getElementById('tms-view');
  if (!slot.firstChild) slot.append(tickView.el);
  slot.hidden = !on;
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

// ── ENTRY POINTS ──────────────────────────────────────────────────────────────

const INDEX_WAIT_MS = 1000; // the list of scans we host; without it those show a placeholder
let indexAsked = false;

/** Show the binder. main.js calls it on every visit. @returns {Promise<void>|undefined} */
export function renderBinder() {
  adding = false;
  if (lost === 'failed') lost = null;
  if (indexAsked) {
    draw();
    return;
  }
  indexAsked = true;
  return Promise.race([loadImageIndex(), new Promise(r => setTimeout(r, INDEX_WAIT_MS))]).then(() => {
    if (onPage()) draw();
  });
}

function openAdd() {
  adding = true;
  showViewSwitch(false);
  renderTMS(() => {
    renderBinder();
    window.scrollTo(0, 0);
    focusOn('binder-add');
  });
  window.scrollTo(0, 0);
  focusOn('binder-back');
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
export function untickBinder() {
  const { owned } = countBinder();
  if (!state.tmsOwned.size) {
    alert(`Nothing is ticked in ${binderLabel()}.`);
    return;
  }
  if (!confirmUntick(owned, `Untick all ${owned} cards in ${binderLabel()}? They stay in it as missing.`)) return;
  bulkOwned(() => {
    state.tmsOwned.clear();
    state.tmsOwnedPrints.clear();
  });
  syncBinder();
}

/** Inline-onclick target (Settings): no chosen cards, and so none owned. */
export function resetTms() {
  if (!state.tmsIncluded.size) {
    alert(`${binderLabel()} is empty.`);
    return;
  }
  const text = `Take every card out of ${binderLabel()}, and forget which ones you have? You can undo this until you reload the page.`;
  if (!confirm(text)) return;
  chooseWithUndo(() => {
    for (const list of [state.tmsIncluded, state.tmsPrints, state.tmsOwned, state.tmsOwnedPrints]) list.clear();
  });
  syncBinder();
}

/** Inline-onclick target (Settings): the downloaded card lists only. */
export function clearTmsCache() {
  if (!confirm('Clear the downloaded card lists of your binders? Your cards and ticks stay, and the lists are loaded again.')) return;
  state.tmsPokeCache.clear();
  state.tmsCacheTimes.clear();
  removeTmsCache();
  looked.clear();
  if (adding) renderTMS();
  else draw();
}
