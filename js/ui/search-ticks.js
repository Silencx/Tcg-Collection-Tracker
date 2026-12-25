// =============================================================================
// ui/search-ticks.js — what can be done with a search result in each collection.
//
// A tick goes into the one collection chosen above the results, through the same rules and
// undo as on its page. A tick that its page could not show again is never made: the button
// then first adds the Pokémon or the language to Master sets, or says why there is none.
// The search files can be a week behind the pages, so a new tick first checks (`listed`)
// that the card is still in the list its page shows.
// =============================================================================

import { state, rememberPlace, saveChk, saveFilter, saveMsPrints, savePoke, saveSetChk, saveSsPrints, tmsOwnedKnown } from '../state.js';
import * as storage from '../storage.js';
import { LANGUAGES, POKESTORE } from '../config.js';
import { cardIsSpecies, dexByNameFrom } from '../api/match-model.js';
import { inPokemonList, inSetList } from '../api/still-listed.js';
import { binderCard, tickInBinder } from './binder.js';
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
const goTo = mode => document.dispatchEvent(new CustomEvent('tcg:set-mode', { detail: { mode } }));
const masterChanged = cards => document.dispatchEvent(new CustomEvent('tcg:master-changed', { detail: { cards } }));

/** Trainers and Energy: only Sets has them, and that has no Japanese cards. */
const noPokemon = (where, badge) => ({
  why: `Not a Pokémon card. ${where} has Pokémon cards only.${badge === 'JP' ? '' : ' Sets has every card.'}`,
});

// ── MASTER SETS ───────────────────────────────────────────────────────────────

const masterBook = {
  get cards() {
    return state.checked;
  },
  get prints() {
    return state.msPrints;
  },
};

function saveMaster() {
  saveChk();
  saveMsPrints();
  rememberPlace({ mode: 'master' });
}

function addPokemon(name) {
  // Nobody has chosen yet: what stands in the list is only the example.
  state.pokemonList = storage.get(POKESTORE) === null ? [name] : [...state.pokemonList, name];
  savePoke();
  masterChanged(true);
}

function showLanguage(badge) {
  state.activeLangs.add(badge);
  saveFilter();
  masterChanged(false);
}

function inMaster(result) {
  const { id, badge, card } = result,
    on = state.checked.has(id);
  const names = storage.get(POKESTORE) === null ? [] : state.pokemonList.filter(p => shows(result, p)),
    tracked = names.length > 0;
  if (on || (tracked && state.activeLangs.has(badge)))
    return tick(
      on,
      'Master sets',
      () => flip(masterBook, 'Master sets', id, saveMaster),
      () => inPokemonList(card.id, badge, names),
    );
  if (tracked) return { label: `Show ${languageName(badge)} in Master sets`, run: () => showLanguage(badge) };
  const name = pokemonOf(result);
  if (!name) return noPokemon('Master sets', badge);
  return { label: `Add ${name} to Master sets`, run: () => addPokemon(name) };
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

// ── MY BINDER ─────────────────────────────────────────────────────────────────

function inBinder(result) {
  const { id } = result,
    has = binderCard(id);
  if (!has) {
    const name = pokemonOf(result);
    if (!name) return noPokemon('My binder', result.badge);
    const add = () => {
      chooseWithUndo(() => state.tmsIncluded.add(id));
      state._tmsCardPokemon.set(id, name); // the binder loads this Pokémon's cards for it
    };
    return { label: 'Add to binder', run: add, listed: () => inPokemonList(result.card.id, result.badge, [name]) };
  }
  // Its page first explains what a tick means now, and a tick from here would hide that.
  if (!tmsOwnedKnown()) return { label: 'Open My binder to tick', run: () => goTo('tms'), leaves: true };
  return tick(has === 'owned', 'My binder', () => tickInBinder(id));
}

/**
 * What the button of a result does now.
 * @param {'master'|'set'|'tms'} where
 * @param {{id:string, badge:string, card:object}} result
 * @returns {{label:string, on?:boolean, run:()=>void, listed?:()=>Promise<boolean|null>, leaves?:boolean} | {why:string}}
 *   `on`: it is a tick, and this is its state. `listed`: to be asked before `run`; only a
 *   true answer lets it go on. `leaves`: it opens a page. `why`: there is no button
 */
export const actionFor = (where, result) => ({ master: inMaster, set: inSets, tms: inBinder })[where](result);
