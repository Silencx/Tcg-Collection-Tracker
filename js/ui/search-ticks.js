// =============================================================================
// ui/search-ticks.js — what can be done with a search result in each collection.
//
// A tick goes into the one collection chosen above the results, through the same rules and
// undo as on its page. A tick that its page could not show again is never made: "+ Add" then
// first adds the Pokémon or the language to that Master set, which can be undone, or a text
// says why there is no button.
// The search files can be a week behind the pages, so a new tick first checks (`listed`)
// that the card is still in the list its page shows.
// =============================================================================

import {
  state,
  addBinder,
  addMset,
  binderTicks,
  changeMset,
  deleteMset,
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
import { ownedIn, setName } from './also-in.js';
import { binderLabel, masterLabel, statusLines } from './also-in-model.js';
import { bulkMaster } from './masterset.js';
import { msetName } from './mset-model.js';
import { applyCard } from './prints-model.js';
import { chooseWithUndo } from './tms.js';
import { bulkTicks, offerUndo } from './undo.js';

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
const tick = (on, run, listed) => ({ label: on ? '✓ Ticked' : 'Tick', on, run, ...(!on && listed && { listed }) });
const openBinderPage = id => document.dispatchEvent(new CustomEvent('tcg:open-binder', { detail: { id } }));

const ADD = '+ Add';

/** Trainers and Energy: only Sets has them, and that has no Japanese cards. */
const noPokemon = badge => ({ why: `Not a Pokémon card.${badge === 'JP' ? '' : ' Choose Sets for it.'}` });

// ── MASTER SETS ───────────────────────────────────────────────────────────────

/** For the undo bar; with one set there is nothing to tell apart. */
const nameOf = id => (msetIds().length > 1 ? `“${msetName(msetOf(id))}”` : 'Master sets');

/** One press adds every card of a Pokémon, so it says so in the undo bar. */
function addPokemon(id, name, badge) {
  if (!msetExists(id)) {
    // Nobody has made a set yet: this makes the first one, with the language of the card in it.
    const made = addMset({ pokes: [name], langs: [...new Set([...state.activeLangs, badge])] });
    if (made) offerUndo(`Made a master set of ${name}`, () => msetExists(made) && deleteMset(made));
    return;
  }
  const { pokes, langs } = msetOf(id),
    newLang = !langs.includes(badge);
  changeMset(id, { pokes: [...pokes, name], ...(newLang && { langs: [...langs, badge] }) });
  offerUndo(`Added all ${name} cards to “${msetName(msetOf(id))}”`, () => {
    if (!msetExists(id)) return;
    const now = msetOf(id);
    changeMset(id, { pokes: now.pokes.filter(p => p !== name), ...(newLang && { langs: now.langs.filter(l => l !== badge) }) });
  });
}

function addLanguage(id, badge) {
  changeMset(id, { langs: [...msetOf(id).langs, badge] });
  offerUndo(`Added ${languageName(badge)} to “${msetName(msetOf(id))}”`, () => {
    if (msetExists(id)) changeMset(id, { langs: msetOf(id).langs.filter(l => l !== badge) });
  });
}

/** Does the set have this card by its illustrator, rarity or name? English cards and their printings only. */
function hasPart(set, { card, badge }) {
  const lang = LANGUAGES.find(l => l.badge === badge);
  return !!lang && !hasOwnSets(lang.code) && inParts(allParts(set), card, themesNow());
}

/** Which of the set's Pokémon this card is of, or that it has it by an illustrator or a theme. */
function tracking(set, result) {
  const names = set.pokes.filter(p => shows(result, p)),
    byPart = !names.length && hasPart(set, result);
  return { names, byPart, tracked: names.length > 0 || byPart };
}

/** @param {string} [mset] which Master set; without one the first */
function inMaster(result, mset = MAIN) {
  const { id, badge, card } = result,
    set = msetExists(mset) ? msetOf(mset) : { pokes: [], parts: [], langs: [] },
    { cards, prints } = msetTicks(mset),
    on = cards.has(id),
    { names, byPart, tracked } = tracking(set, result);
  if (on || (tracked && set.langs.includes(badge)))
    return tick(
      on,
      () => bulkMaster(nameOf(mset), () => applyCard(cards, prints, id, !cards.has(id)), mset),
      () => (byPart ? inEnglishList(card.id) : inPokemonList(card.id, badge, names)),
    );
  if (tracked) return { label: ADD, adds: `${languageName(badge)} cards`, run: () => addLanguage(mset, badge) };
  const name = pokemonOf(result);
  if (!name) return noPokemon(badge);
  return { label: ADD, adds: `all ${name} cards`, run: () => addPokemon(mset, name, badge) };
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
    () => flip(setBook, 'Sets', id, save),
    () => inSetList(card.id, place.set, place.lang),
  );
}

// ── BINDERS ─────────────────────────────────────────────────────────────────

/** @param {string} [binder] which one; without one the first */
function inBinder(result, binder = MAIN) {
  const { id } = result,
    has = binderCard(id, binder);
  if (!has) {
    const name = pokemonOf(result);
    if (!name) return noPokemon(result.badge);
    const add = () => {
      if (!binderExists(binder)) addBinder({});
      chooseWithUndo(() => binderTicks(binder).cards.add(id), binder);
      state._tmsCardPokemon.set(id, name); // the binder loads this Pokémon's cards for it
    };
    return { label: ADD, run: add, listed: () => inPokemonList(result.card.id, result.badge, [name]) };
  }
  // Its page first explains what a tick means now, and a tick from here would hide that.
  if (!tmsOwnedKnown(binder)) return { label: 'Open binder', run: () => openBinderPage(binder), leaves: true };
  return tick(has === 'owned', () => tickInBinder(id, binder));
}

/**
 * What the button of a result does now.
 * @param {string} where 'set', 'master:<id>' or 'tms:<id>'
 * @param {{id:string, badge:string, card:object}} result
 * @returns {{label:string, adds?:string, on?:boolean, run:()=>void, listed?:()=>Promise<boolean|null>, leaves?:boolean} | {why:string}}
 *   `adds`: what else comes along with this card. `on`: it is a tick, and this is its state. `listed`: to be asked before `run`; only a
 *   true answer lets it go on. `leaves`: it opens a page. `why`: there is no button
 */
export function actionFor(where, result) {
  const [collection, id] = where.split(':');
  return { master: inMaster, set: inSets, tms: inBinder }[collection](result, id);
}

// ── WHERE YOU HAVE IT ─────────────────────────────────────────────────────────

/** Have you ticked anything of this set, in this language? */
function setStarted({ badge, card }) {
  const start = `${badge}_${card.set.id}-`;
  for (const id of state.ssChecked) if (id.startsWith(start)) return true;
  return false;
}

/**
 * Do you own this card, in any list? It only reads: the lists stay apart.
 * @returns {string[]} the lines under a result
 */
export function statusOf(result) {
  const { id, badge, card } = result,
    missing = [],
    unsure = [];
  if (!state.ssChecked.has(id) && setStarted(result)) missing.push(setName(card.set.id, badge));
  const masters = msetIds();
  for (const m of masters) {
    const set = msetOf(m);
    if (!msetTicks(m).cards.has(id) && set.langs.includes(badge) && tracking(set, result).tracked)
      missing.push(masterLabel(msetName(set), masters.length));
  }
  const binders = binderIds();
  for (const b of binders) {
    const has = binderCard(id, b),
      name = binderLabel(binderName(b), binders.length);
    if (has && !tmsOwnedKnown(b)) unsure.push(name);
    else if (has === 'missing') missing.push(name);
  }
  return statusLines({ owned: ownedIn(id), missing, unsure });
}
