// =============================================================================
// ui/search.js — find any card from any page, and tick it in ONE collection.
//
// The field stands in the header; its panel opens under it, and on a phone the two fill the
// screen. The collection is chosen above the results and starts at the page you are on.
// Finding is in api/search-model.js, one result in search-rows.js, its button in
// search-ticks.js.
//
// It opens on a click, on typing or on Enter, not when the Tab key only passes through.
// =============================================================================

import { state, binderTicks, msetOf } from '../state.js';
import { binderExists, binderIds, binderName } from '../binders.js';
import { MAIN, msetExists, msetIds } from '../msets.js';
import { BADGE_ORDER, LANGUAGES } from '../config.js';
import { loadImageIndex } from '../api/local-images.js';
import { searchList } from '../api/search.js';
import { loadFor } from '../api/themes.js';
import { allParts } from '../api/themes-model.js';
import { enoughTyped, parseQuery, searchCards, speciesWords, wordsOf } from '../api/search-model.js';
import { loadSetNames } from './also-in.js';
import { enterDialog, leaveDialog } from './dialog.js';
import { el } from './dom.js';
import { msetName } from './mset-model.js';
import { mkRow, resultOf } from './search-rows.js';
import { languageName } from './search-ticks.js';

const PHONE = '(max-width:760px)'; // as in ui/menus.js
const WAIT_MS = 180; // after the last letter
const PAGE = 40;
const PRICES_AT_ONCE = 4;
const PRICE_WAIT_MS = 500; // a list that is scrolled past or typed away asks for no prices

const PLACES = [
  ['master', 'Master sets'],
  ['set', 'Sets'],
  ['tms', 'My binders'],
];

const $ = id => document.getElementById(id);
const phone = () => window.matchMedia(PHONE).matches;

let isOpen = false;
let where = 'set'; // the collection searched and ticked in
const which = { master: MAIN, tms: MAIN }; // the Master set and the binder, while that is where
let openedOn = null; // the page it was opened on last: on another one the choices start over
let chosen = {}; // collection → the language picked for it here, '' = my languages
let run = 0; // an answer that arrives after a newer question is dropped
let timer = null;
let found = []; // every result, best first
let rows = []; // the ones on screen

// ── LANGUAGES ─────────────────────────────────────────────────────────────────

const inOrder = badges => BADGE_ORDER.filter(b => badges.has(b));

/** The languages you collect in, for this collection. Sets has one: that of its list of sets. */
function myLanguages() {
  if (where === 'set') return [LANGUAGES.find(l => l.code === state.ssPickerLang)?.badge || 'EN'];
  const inBinder = new Set(where === 'tms' ? [...binderTicks(which.tms).cards].map(id => id.slice(0, id.indexOf('_'))) : []);
  const mine = inOrder(inBinder.size ? inBinder : new Set(msetOf(where === 'master' ? which.master : state.msId).langs));
  return mine.length ? mine : ['EN'];
}

const languages = () => (chosen[where] ? [chosen[where]] : myLanguages());

function languageSelect() {
  const box = el('select', 'sr-select');
  box.id = 'search-lang';
  box.setAttribute('aria-label', 'Language of the cards');
  const add = (value, text) => {
    const o = el('option', '', text);
    o.value = value;
    box.append(o);
  };
  const mine = myLanguages();
  if (mine.length > 1) add('', `My languages (${mine.join(', ')})`);
  for (const b of BADGE_ORDER) if (where !== 'set' || b !== 'JP') add(b, languageName(b));
  box.value = chosen[where] || (mine.length > 1 ? '' : mine[0]);
  box.addEventListener('change', () => {
    chosen[where] = box.value;
    search();
  });
  return box;
}

// ── THE PANEL ─────────────────────────────────────────────────────────────────

function placeSwitch() {
  const box = el('div', 'view-switch sr-places');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Collection to search and tick in');
  for (const [id, name] of PLACES) {
    const b = el('button', 'view-opt', name);
    b.type = 'button';
    b.classList.toggle('active', id === where);
    b.setAttribute('aria-pressed', String(id === where));
    b.addEventListener('click', () => {
      if (id === where) return;
      where = id;
      drawHead();
      search();
      document.querySelector('.sr-places .active').focus({ preventScroll: true });
    });
    box.append(b);
  }
  return box;
}

/** What there can be several of: every id, and what one is called. */
const SEVERAL = {
  master: { ids: msetIds, exists: msetExists, name: id => msetName(msetOf(id)), label: 'Master set to tick in' },
  tms: { ids: binderIds, exists: binderExists, name: binderName, label: 'Binder to tick in' },
};

/** `where`, down to the one list: 'master:<id>', 'tms:<id>' or 'set'. */
const listOf = () => (where in which ? `${where}:${which[where]}` : where);

function placeName() {
  const { exists, name } = SEVERAL[where] || {};
  if (exists?.(which[where])) return `“${name(which[where])}”`;
  if (where === 'master') return 'a new master set';
  if (where === 'tms') return binderName(which.tms);
  return PLACES.find(p => p[0] === where)[1];
}

/** With more than one Master set or binder: which one. null when there is nothing to choose. */
function whichSelect() {
  const { ids, name, label } = SEVERAL[where] || {};
  if (!ids || ids().length < 2) return null;
  const box = el('select', 'sr-select');
  box.id = 'search-which';
  box.setAttribute('aria-label', label);
  for (const id of ids()) {
    const o = el('option', '', name(id));
    o.value = id;
    box.append(o);
  }
  box.value = which[where];
  box.addEventListener('change', () => {
    which[where] = box.value;
    delete chosen[where]; // each has its own languages
    drawHead();
    search();
    $('search-which').focus({ preventScroll: true });
  });
  return box;
}

const badgesIn = ids => [...new Set([...ids].map(id => id.slice(0, id.indexOf('_'))))];

/**
 * The languages you collect in another list and that are not searched here, and the list with
 * most of them: a card you own in Japanese would else seem to be missing. null: none, or you
 * chose the language yourself.
 */
function searchedElsewhere() {
  if (chosen[where]) return null;
  const here = languages();
  const lists = [
    ...msetIds().map(id => ({ place: 'master', id, langs: msetOf(id).langs })),
    ...binderIds().map(id => ({ place: 'tms', id, langs: badgesIn(binderTicks(id).cards) })),
  ].map(l => ({ ...l, langs: l.langs.filter(b => !here.includes(b)) }));
  const most = Math.max(0, ...lists.map(l => l.langs.length));
  return most ? lists.find(l => l.langs.length === most) : null;
}

function elsewhereNote({ place, id, langs }) {
  const p = el('p', 'sr-note', 'Not all your languages are searched here. ');
  const names = langs.length > 2 ? `${langs.length} more languages` : langs.map(languageName).join(' and ');
  const b = el('button', 'dash-link', `Search “${SEVERAL[place].name(id)}” for ${names}`);
  b.type = 'button';
  b.addEventListener('click', () => {
    where = place;
    which[place] = id;
    delete chosen[place];
    drawHead();
    search();
    $('search-input').focus({ preventScroll: true });
  });
  p.append(b);
  return p;
}

/** What is said once above the results, about all of them. */
function headNotes() {
  const byPrint = state.printView !== 'off' ? ' Choose the version on the card’s own page.' : '';
  const other = searchedElsewhere();
  return [el('p', 'sr-note', `What you tick or add goes into ${placeName()}.${byPrint}`), ...(other ? [elsewhereNote(other)] : [])];
}

let headFor = ''; // the list's name when the head was drawn

function drawHead() {
  headFor = placeName();
  const top = el('div', 'sr-head');
  top.append(...[placeSwitch(), whichSelect(), languageSelect()].filter(Boolean));
  const notes = el('div', 'sr-notes');
  notes.id = 'search-notes';
  notes.append(...headNotes());
  $('search-head').replaceChildren(top, notes);
}

function drawPanel() {
  const head = el('div'),
    status = el('p', 'sr-status'),
    list = el('ul', 'sr-list'),
    more = el('button', 'btn-plain sr-more', 'Show more');
  head.id = 'search-head';
  status.id = 'search-status';
  status.setAttribute('role', 'status');
  list.id = 'search-list';
  list.setAttribute('aria-label', 'Cards found');
  more.id = 'search-more';
  more.type = 'button';
  more.hidden = true;
  more.addEventListener('click', () => {
    const at = rows.length;
    addRows();
    rows[at]?.node.querySelector('button').focus({ preventScroll: true });
  });
  $('search-panel').append(head, status, list, more);
}

/** The status line: a text, and perhaps something to do about it. */
function say(text, label, act) {
  const box = $('search-status');
  box.replaceChildren(text);
  if (!label) return;
  const b = el('button', 'dash-link', label);
  b.type = 'button';
  b.addEventListener('click', act);
  box.append(' ', b);
}

// ── SEARCHING ─────────────────────────────────────────────────────────────────

/** A card in each language asked for. The one whose name was typed ("glurak") goes first. */
function inLanguages(cards, query) {
  const words = parseQuery(query).map(t => t.word);
  const named = (card, b) => {
    const own = card.names?.[b] && wordsOf(card.names[b]).replaceAll(' ', '');
    const english = wordsOf(card.name).replaceAll(' ', '');
    return !!own && words.some(w => w.length > 2 && own.includes(w) && !english.includes(w));
  };
  return cards.flatMap(card => {
    const first = card.langs.filter(b => named(card, b));
    return [...inOrder(new Set(first)), ...inOrder(new Set(card.langs.filter(b => !first.includes(b))))].map(b => resultOf(card, b));
  });
}

function clearRows() {
  found = [];
  rows = [];
  $('search-list').replaceChildren();
  $('search-more').hidden = true;
}

function sayFound(loose) {
  const n = found.length,
    of = languages().map(languageName).join(', ');
  if (n) {
    const count = `${n.toLocaleString()} ${n === 1 ? 'card' : 'cards'} found.`;
    say(loose ? `No set has ${loose.toUpperCase()} cards. These are all cards with that number. ${count}` : count);
    return;
  }
  const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test($('search-input').value);
  if (where === 'set' && kana) {
    say('Sets has no Japanese cards. Choose Master sets or My binders.');
    return;
  }
  const scope = languages().length > 1 ? 'your languages' : of;
  say(`No card found in ${scope}. Try fewer words or another language. New cards can take a week.`);
}

async function search() {
  clearTimeout(timer);
  const query = $('search-input').value,
    mine = ++run;
  if (!isOpen) return;
  $('search-notes').replaceChildren(...headNotes());
  if (!enoughTyped(query)) {
    clearRows();
    say('For example: charizard 199, pikachu 151 or 199/165.');
    return;
  }
  const slow = setTimeout(() => mine === run && say('Loading the card lists…'), 250);
  try {
    const [list] = await Promise.all([searchList(where === 'set', languages()), loadImageIndex(), loadSetNames()]);
    if (mine !== run) return;
    const { cards, loose } = searchCards(list, query, speciesWords(state.speciesCatalog, state.nativeNames));
    clearRows();
    found = inLanguages(cards, query);
    addRows();
    $('search-panel').scrollTop = 0;
    sayFound(loose);
  } catch (e) {
    console.warn('[search] card lists failed:', e.message);
    if (mine !== run) return;
    clearRows();
    say('The card lists could not be loaded.', 'Try again', () => {
      $('search-input').focus(); // the button goes
      search();
    });
  } finally {
    clearTimeout(slow);
  }
}

function searchSoon() {
  clearTimeout(timer);
  timer = setTimeout(search, WAIT_MS);
}

// ── RESULTS ───────────────────────────────────────────────────────────────────

function addRows() {
  const next = found.slice(rows.length, rows.length + PAGE).map(r => mkRow(r, listOf(), acted));
  rows.push(...next);
  $('search-list').append(...next.map(r => r.node));
  next.forEach(r => watcher.observe(r.node));
  $('search-more').hidden = rows.length >= found.length;
}

function repaint() {
  // A set without a name of its own is called after its Pokémon, and one may be added here.
  if (headFor !== placeName()) drawHead();
  rows.forEach(r => r.paint());
}

/** A result's button was pressed. Its page follows, as after an undo. */
function acted({ leaves }) {
  if (leaves) {
    close();
    return;
  }
  repaint();
  document.dispatchEvent(new CustomEvent('tcg:ticks-synced'));
}

// Prices: only of results that stay in view, a few at a time.
const queue = new Set();
let busy = 0;
const watcher = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) queue.add(target);
    else queue.delete(target);
  }
  setTimeout(nextPrice, PRICE_WAIT_MS);
});

function nextPrice() {
  while (busy < PRICES_AT_ONCE && queue.size) {
    const [node] = queue;
    queue.delete(node);
    const row = rows.find(r => r.node === node);
    if (!row) continue;
    watcher.unobserve(node);
    busy++;
    row.price().finally(() => {
      busy--;
      nextPrice();
    });
  }
}

function pricesAgain() {
  for (const { node, clearPrice } of rows) {
    clearPrice();
    watcher.unobserve(node);
    watcher.observe(node);
  }
}

// ── OPEN AND CLOSED ───────────────────────────────────────────────────────────

/** The collection of the page; on Home the one ticked in last. */
const pagePlace = () => (state.appMode === 'dash' ? state.lastPlaces[0]?.mode || 'set' : state.appMode);

function open() {
  if (isOpen) return;
  isOpen = true;
  if (Object.keys(which).some(w => !SEVERAL[w].exists(which[w]))) openedOn = null; // deleted since
  if (openedOn !== state.appMode) {
    where = pagePlace();
    chosen = {};
    which.master = state.msId;
    which.tms = state.bdId;
  }
  // On its own page it is the open one; elsewhere the one chosen here before stays.
  if (state.appMode === 'master' && state.msOpen) which.master = state.msId;
  if (state.appMode === 'tms' && state.bdOpen) which.tms = state.bdId;
  openedOn = state.appMode;
  drawHead();
  $('search').classList.add('open');
  $('search-panel').hidden = false;
  if (phone()) {
    $('search').setAttribute('aria-modal', 'true');
    $('search').setAttribute('role', 'dialog');
    enterDialog($('search'), close, $('search-input'));
  }
  searchList(where === 'set', languages()).catch(() => {}); // a head start; search() says so if it fails
  search();
  // A set of an illustrator or a rarity knows its cards once this is here.
  const parts = msetIds().flatMap(id => allParts(msetOf(id)));
  if (parts.length) loadFor(parts).then(() => isOpen && repaint());
}

function close() {
  if (!isOpen) return;
  isOpen = false;
  run++;
  clearTimeout(timer);
  $('search').classList.remove('open');
  $('search-panel').hidden = true;
  $('search').removeAttribute('aria-modal');
  $('search').setAttribute('role', 'search');
  leaveDialog($('search'));
}

/** Opened by hand: what was typed last is selected, so typing replaces it. */
function openToType() {
  if (isOpen) return;
  open();
  $('search-input').focus({ preventScroll: true });
  $('search-input').select();
}

/** Clicks and focus elsewhere close it on a wide screen, but not in what stands over it. */
function onLeave(e) {
  if (!isOpen || phone()) return;
  if (e.target.closest?.('#search,#undo-bar,#preview-overlay') || !e.target.isConnected) return;
  close();
}

function onKey(e) {
  if (e.key === 'Escape' && isOpen) {
    e.stopPropagation();
    $('search-input').focus();
    close();
    return;
  }
  if (e.target.id !== 'search-input' || (e.key !== 'Enter' && e.key !== 'ArrowDown') || e.isComposing) return;
  e.preventDefault();
  if (!isOpen) {
    open();
    return;
  }
  // The first result, or on a phone just the keyboard out of the way.
  if (e.key === 'Enter' && phone()) $('search-input').blur();
  else rows[0]?.node.querySelector('button').focus();
}

/** Wire search. Called once at boot, when the page's own controls are in place. */
export function initSearch() {
  drawPanel();
  const input = $('search-input');
  input.addEventListener('click', openToType);
  input.addEventListener('input', () => {
    open();
    searchSoon();
  });
  $('search').addEventListener('keydown', onKey);
  $('search-close').addEventListener('click', () => {
    input.focus();
    close();
  });
  $('search-open').addEventListener('click', openToType);
  for (const b of document.querySelectorAll('.search-mini')) b.addEventListener('click', openToType);
  // On a phone the wide button scrolls away; the bar then has a small one.
  new IntersectionObserver(([row]) => document.body.classList.toggle('top-gone', !row.isIntersecting)).observe($('top-row'));
  document.addEventListener('pointerdown', onLeave);
  document.addEventListener('focusin', onLeave);
  window.matchMedia(PHONE).addEventListener('change', close);
  document.addEventListener('tcg:set-mode', close);
  document.addEventListener('tcg:ticks-synced', () => isOpen && repaint());
  document.addEventListener('tcg:price-cur', () => isOpen && pricesAgain());
}
