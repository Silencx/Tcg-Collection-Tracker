// =============================================================================
// ui/poke-names.js — the language of the Pokémon search, chosen in Settings: in "Add cards"
// (ui/tms.js) and where a Master set is made (ui/mset-picker.js). Names on screen only: what is
// saved is always the English name, and which languages you collect is a choice of its own.
// =============================================================================

import { state, savePokeNames } from '../state.js';
import { NAME_LANGS, nameIn, searchSpecies } from '../api/species-model.js';

export const OTHER_LANGUAGE = 'Found in another language';

/** @returns {Array<{name, dex, gen, via?}>} see searchSpecies */
export const findPokes = (query, gen = 0) =>
  searchSpecies(state.speciesCatalog, query, { native: state.nativeNames, lang: state.pokeNames, gen });

/** What a tile says: the name in your language, and below it the one that was found, or the English one. */
export function tileNames({ name, via }) {
  const own = nameIn(state.nativeNames, state.pokeNames, name);
  return { label: own, also: via ? `(${via})` : own === name ? '' : name };
}

/** Inline-onclick target (Settings): one of NAME_LANGS. */
export function setPokeNames(lang) {
  if (NAME_LANGS.includes(lang) && lang !== state.pokeNames) {
    state.pokeNames = lang;
    savePokeNames();
    document.dispatchEvent(new CustomEvent('tcg:poke-names'));
  }
  syncPokeNamesUI();
}

export function syncPokeNamesUI() {
  let chosen = '';
  document.querySelectorAll('.names-opt').forEach(b => {
    const on = b.dataset.names === state.pokeNames;
    if (on) chosen = b.textContent;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const note = document.getElementById('names-note');
  if (note)
    note.textContent = `Used when you search for a Pokémon.${state.pokeNames === 'EN' ? '' : ` ${chosen} first; English names work too.`}`;
}
