// =============================================================================
// ui/search-ticks.js — what can be done with a search result in each collection.
//
// A tick goes into the one collection chosen above the results, through the same rules and
// undo as on its page. A tick that its page could not show again is never made: the button
// then first adds the Pokémon or the language to that Master set, or says why there is none.
// The search files can be a week behind the pages, so a new tick first checks (`listed`)
// that the card is still in the list its page shows.
// =============================================================================

import {
  state,
  addBinder,
  addMset,
  binderTicks,
  changeMset,
  msetOf,
  msetTicks,
  rememberPlace,
  saveSetChk,
  saveSsPrints,
  tmsOwnedKnown,
} from '../state.js';
import { binderExists, binderIds, binderName } from '../binders.js';
import { MAIN, msetExists, msetIds } from '../msets.js';
import { LANGUAGES } from '../config.js';
import { cardIsSpecies, dexByNameFrom } from '../api/match-model.js';
import { hasOwnSets } from '../api/printed-model.js';
import { inEnglishList, inPokemonList, inSetList } from '../api/still-listed.js';
import { allParts, inParts } from '../api/themes-model.js';
import { themesNow } from '../api/themes.js';
import { binderCard, tickInBinder } from './binder.js';
import { bulkMaster } from './masterset.js';
import { msetName } from './mset-model.js';
import { applyCard } from './prints-model.js';
import { chooseWithUndo } from './tms.js';
import { bulkTicks } from './undo.js';

export const languageName = badge => (badge === 'JP' ? 'Japanese' : LANGUAGES.find(l => l.badge === badge)?.label || badge);

let dexByName = null,
  dexOf = null; // the catalogue dexByName was made from: boot may replace it

/** Is this result one of a Pokémon's cards, as Master sets and My binder decide it? */
function shows(result, species) {
  if (dexOf !== state.speciesCatalog) {
    dexOf = state.speciesCatalog;
    dexByName = dexByNameFrom(dexOf);
  }
  const { name, dex } = result.card;
  // The Japanese lists go by name only (jp-source.js).
  return cardIsSpecies({ name, dexIds: result.badge === 'JP' ? [] : dex }, species, dexByName);
}

function pokemonOf(result) {
  if (result.pokemon === undefined) result.pokemon = state.speciesCatalog.find(p => shows(result, p.name))?.name || null;
  return result.pokemon;
}

/** Tick or untick the whole card; prints are named on the collection's own page. */
function flip(book, where, id, save) {
  bulkTicks(book, where, save, () => applyCard(book.cards, book.prints, id, !book.cards.has(id)));
}

/** `listed` is asked before a new tick only: one that is there can always be taken away. */
const tick = (on, where, run, listed) => ({
  label: on ? `✓ Ticked in ${where}` : `Tick in ${where}`,
  on,
  run,
  ...(!on && listed && { listed }),
});
const openBinderPage = id => document.dispatchEvent(new CustomEvent('tcg:open-binder', { detail: { id } }));

/** Trainers and Energy: only Sets has them, and that has no Japanese cards. */
const noPokemon = (where, badge) => ({
  why: `Not a Pokémon card. ${where} has Pokémon cards only.${badge === 'JP' ? '' : ' Sets has every card.'}`,
});

// ── MASTER SETS ───────────────────────────────────────────────────────────────

/** For the undo bar; with one set there is nothing to tell apart. */
const nameOf = id => (msetIds().length > 1 ? `“${msetName(msetOf(id))}”` : 'Master sets');

function addPokemon(id, name) {
  // Nobody has made a set yet: this makes the first one.
  if (!msetExists(id)) addMset({ pokes: [name], langs: [...state.activeLangs] });
  else changeMset(id, { pokes: [...msetOf(id).pokes, name] });
}

/** Does the set have this card by its illustrator, rarity or name? English cards and their printings only. */
function hasPart(set, { card, badge }) {
  const lang = LANGUAGES.find(l => l.badge === badge);
  return !!lang && !hasOwnSets(lang.code) && inParts(allParts(set), card, themesNow());
}

/** @param {string} [mset] which Master set; without one the first */
function inMaster(result, mset = MAIN) {
  const { id, badge, card } = result,
    set = msetExists(mset) ? msetOf(mset) : { pokes: [], parts: [], langs: [] },
    { cards, prints } = msetTicks(mset),
    on = cards.has(id),
    where = msetIds().length > 1 ? 'this set' : 'Master sets'; // the choice above the results names it
  const names = set.pokes.filter(p => shows(result, p)),
    byPart = !names.length && hasPart(set, result),
    tracked = names.length > 0 || byPart;
  if (on || (tracked && set.langs.includes(badge)))
    return tick(
      on,
      where,
      () => bulkMaster(nameOf(mset), () => applyCard(cards, prints, id, !cards.has(id)), mset),
      () => (byPart ? inEnglishList(card.id) : inPokemonList(card.id, badge, names)),
    );
  if (tracked) return { label: `Show ${languageName(badge)} in ${where}`, run: () => changeMset(mset, { langs: [...set.langs, badge] }) };
  const name = pokemonOf(result);
  if (!name) return { why: `Not a Pokémon card, so there is no Pokémon to add for it.${badge === 'JP' ? '' : ' Sets has every card.'}` };
  return { label: `Add ${name} to ${where}`, run: () => addPokemon(mset, name) };
}

// ── SETS ──────────────────────────────────────────────────────────────────────

const setBook = {
  get cards() {
    return state.ssChecked;
  },
  get prints() {
    return state.ssPrints;
  },
};

function inSets({ id, badge, card }) {
  const place = { mode: 'set', set: card.set.id, lang: LANGUAGES.find(l => l.badge === badge).code };
  const save = () => {
    saveSsPrints();
    saveSetChk();
    rememberPlace(place);
  };
  return tick(
    state.ssChecked.has(id),
    'Sets',
    () => flip(setBook, 'Sets', id, save),
    () => inSetList(card.id, place.set, place.lang),
  );
}

// ── BINDERS ─────────────────────────────────────────────────────────────────

/** @param {string} [binder] which one; without one the first */
function inBinder(result, binder = MAIN) {
  const { id } = result,
    where = binderIds().length > 1 ? 'this binder' : binderName(binder), // as for Master sets
    has = binderCard(id, binder);
  if (!has) {
    const name = pokemonOf(result);
    if (!name) return noPokemon('A binder', result.badge);
    const add = () => {
      if (!binderExists(binder)) addBinder({});
      chooseWithUndo(() => binderTicks(binder).cards.add(id), binder);
      state._tmsCardPokemon.set(id, name); // the binder loads this Pokémon's cards for it
    };
    return {
      label: binderIds().length > 1 ? 'Add to this binder' : 'Add to binder',
      run: add,
      listed: () => inPokemonList(result.card.id, result.badge, [name]),
    };
  }
  // Its page first explains what a tick means now, and a tick from here would hide that.
  if (!tmsOwnedKnown(binder)) return { label: 'Open the binder to tick', run: () => openBinderPage(binder), leaves: true };
  return tick(has === 'owned', where, () => tickInBinder(id, binder));
}

/**
 * What the button of a result does now.
 * @param {string} where 'set', 'master:<id>' or 'tms:<id>'
 * @param {{id:string, badge:string, card:object}} result
 * @returns {{label:string, on?:boolean, run:()=>void, listed?:()=>Promise<boolean|null>, leaves?:boolean} | {why:string}}
 *   `on`: it is a tick, and this is its state. `listed`: to be asked before `run`; only a
 *   true answer lets it go on. `leaves`: it opens a page. `why`: there is no button
 */
export function actionFor(where, result) {
  const [collection, id] = where.split(':');
  return { master: inMaster, set: inSets, tms: inBinder }[collection](result, id);
}
