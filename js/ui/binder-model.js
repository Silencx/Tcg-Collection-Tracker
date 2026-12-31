// =============================================================================
// ui/binder-model.js — a list of cards you choose first and tick later. DOM-free.
//
// Two pairs of lists: the cards and prints you CHOSE, and the ones you OWN. Every function
// takes them as `lists`, never from state.js, so another list like it can use the same rules.
//
//   lists = { cards, prints, owned: { cards, prints } }
//
// PLACES. The binder is counted in places. With print tracking on (`byPrint`) every chosen
// print is one; without it, or without a chosen print, the card is. A place is 'owned',
// 'missing', or 'unnamed': you ticked the card without saying which print. That one is not
// counted as owned until you do. The other checklists cannot use this rule: they only track
// a card with two or more prints, and here one chosen print already says which one you want.
//
// An owned mark on a card that is not chosen is ignored, not deleted. It can be there when
// one tab takes a card out while another ticks it, or when the chosen list was damaged.
// =============================================================================

import { copyTicks, ticksChanged } from '../ticks-model.js';
import { applyCard, cardsNamed, forgetPlaces, printId, splitPrintId } from './prints-model.js';

/** Card id → the print keys chosen for it, in one pass over the list. */
export function chosenKeys({ cards, prints }) {
  const out = new Map();
  for (const id of prints) {
    const { cardId, key } = splitPrintId(id);
    if (key && cards.has(cardId)) (out.get(cardId) || out.set(cardId, []).get(cardId)).push(key);
  }
  return out;
}

/**
 * The state of any place, for as long as the lists do not change.
 * @returns {(cardId:string, key:string|null) => 'owned'|'unnamed'|'missing'}
 */
export function placeStates({ owned }, byPrint) {
  const named = byPrint ? cardsNamed(owned.prints) : null;
  return (cardId, key) => {
    const has = owned.cards.has(cardId);
    if (!byPrint || !key) return has ? 'owned' : 'missing';
    if (owned.prints.has(printId(cardId, key))) return 'owned';
    return has && !named.has(cardId) ? 'unnamed' : 'missing';
  };
}

/** Every place, in the order the cards were chosen: [{cardId, key, state}]. `key` null: the card. */
export function binderPlaces(lists, byPrint) {
  const keys = byPrint ? chosenKeys(lists) : new Map();
  const stateOf = placeStates(lists, byPrint);
  return [...lists.cards].flatMap(cardId => (keys.get(cardId) || [null]).map(key => ({ cardId, key, state: stateOf(cardId, key) })));
}

/** "12 of 40", as numbers. */
export function binderCount(lists, byPrint) {
  const places = binderPlaces(lists, byPrint);
  return { owned: places.filter(p => p.state === 'owned').length, total: places.length };
}

/**
 * Is a place in the 'all' / 'missing' / 'owned' / 'unnamed' view? An unnamed one is still to be
 * done: missing. The card it is on is owned all the same, so a tile that is about the whole card
 * (`ofCard`) is in both.
 */
export function inBinderView(view, state, ofCard = false) {
  if (view === 'all') return true;
  if (view === 'unnamed') return state === 'unnamed';
  if (view === 'missing') return state !== 'owned';
  return state === 'owned' || (ofCard && state === 'unnamed');
}

/**
 * Tick or untick places of one card: "I have it". Unticking the last print unticks the card.
 * @param {(string|null)[]} keys the prints meant, or [null] for the card
 */
export function tickPlaces({ owned }, cardId, keys, on) {
  if (keys[0] === null) {
    applyCard(owned.cards, owned.prints, cardId, on);
    return;
  }
  for (const key of keys) {
    if (on) owned.prints.add(printId(cardId, key));
    else owned.prints.delete(printId(cardId, key));
  }
  if (on) owned.cards.add(cardId);
  else if (!cardsNamed(owned.prints).has(cardId)) owned.cards.delete(cardId);
}

/**
 * Change what is chosen. What is taken out is no longer owned either: a print loses its own
 * mark, and a card whose only owned print goes is not owned any more.
 */
export function changeChosen(lists, mutate) {
  const before = copyTicks({ cards: lists.cards, prints: lists.prints });
  mutate();
  const change = ticksChanged(before, { cards: lists.cards, prints: lists.prints });
  if (change) forgetPlaces(lists.owned, change.cards.removed, change.prints.removed);
}

/** "I have all of them": every chosen card and print. */
export function ownAll({ cards, prints, owned }) {
  for (const id of cards) owned.cards.add(id);
  for (const id of prints) owned.prints.add(id);
}

// ── ORDER ─────────────────────────────────────────────────────────────────────

/**
 * The cards in groups for the page: by Pokémon, or by set. Inside a Pokémon the cards go by
 * set. Cards without data come last, in a group of their own.
 * @param {Array<{id, pokeName, setId, setName, releaseDate, localId, lang}>} cards
 * @param {object} by
 * @param {'poke'|'set'} by.sort
 * @param {boolean} by.newestFirst Master sets' order of sets
 * @param {(name:string)=>number} by.dexOf
 * @param {string[]} by.langs badges, in display order
 * @returns {Array<{key:string, title:string, cards:object[]}>}
 */
export function groupCards(cards, { sort, newestFirst, dexOf, langs }) {
  const collator = new Intl.Collator('en', { numeric: true });
  const day = c => String(c.releaseDate || '').replaceAll('/', '-');
  const bySet = (a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0) * (newestFirst ? -1 : 1) || collator.compare(a.setId, b.setId);
  const inSet = (a, b) => collator.compare(a.localId, b.localId) || langs.indexOf(a.lang) - langs.indexOf(b.lang);
  const byPoke = (a, b) => dexOf(a.pokeName) - dexOf(b.pokeName) || collator.compare(a.pokeName, b.pokeName);
  const known = cards.filter(c => c.pokeName);
  known.sort((a, b) => (sort === 'set' ? bySet(a, b) : byPoke(a, b) || bySet(a, b)) || inSet(a, b));

  const groups = new Map();
  const put = (key, title, c) => (groups.get(key) || groups.set(key, { key, title, cards: [] }).get(key)).cards.push(c);
  for (const c of known) {
    if (sort === 'set') put(c.setId, c.setName, c);
    else put(c.pokeName, c.pokeName, c);
  }
  for (const c of cards) if (!c.pokeName) put('?', 'Cards without data', c);
  return [...groups.values()];
}
