// =============================================================================
// ui/onboarding.js — first-run Pokémon picker.
//
// A MASTER-SET question, so it is asked on the way INTO Master set and nowhere
// else — never at boot, which would make every first-time visitor choose a Pokémon
// line before they could see Home. main.js calls this from MODE_ENTER.master, once,
// when POKESTORE has never been saved (a fresh browser — not a restored session/shared link, which
// already persists its own Pokémon list via applySession's savePoke() call).
//
// Lets a first-time visitor search the Pokémon catalogue (state.speciesCatalog) and pick their own tracked
// Pokémon instead of silently loading the Seedot/Nuzleaf/Shiftry demo list.
// "Try the demo" keeps DEFAULT_POKEMON. Either path saves via the normal
// savePoke() — identical persistence to any other Pokémon-list edit.
//
// `onCancel` is what makes asking here safe: the modal covers the page, so
// arriving at it by clicking a mode button (rather than by loading the app) has
// to have a way back out that does NOT commit a Pokémon list.
// =============================================================================

import { state, savePoke } from '../state.js';
import { DEFAULT_POKEMON } from '../config.js';
import { searchSpecies } from '../api/species-model.js';
import { escapeHtml } from './html.js';
import { enterDialog, leaveDialog } from './dialog.js';

/**
 * Show the modal.
 *
 * @param {() => void} onDone    runs once state.pokemonList is settled + saved.
 * @param {() => void} onCancel  runs if the visitor backs out without choosing;
 *   nothing is saved, so the next visit to Master set asks again.
 */
export function showFirstRunModal(onDone, onCancel) {
  const overlay = document.createElement('div');
  overlay.className = 'first-run-overlay open';
  overlay.innerHTML = `
    <div class="first-run-modal" role="dialog" aria-modal="true" aria-label="Track your own master set">
      <div class="first-run-head">
        <button type="button" class="first-run-close" aria-label="Close">&times;</button>
        <div class="first-run-title">Track your own master set</div>
        <div class="first-run-sub">Pick any Pokémon to build a checklist across every set and language.</div>
      </div>
      <div class="first-run-body">
        <input type="text" class="first-run-search" placeholder="Search Pokémon…" aria-label="Search Pokémon" autocomplete="off">
        <div class="first-run-grid"></div>
      </div>
      <div class="first-run-foot">
        <p class="first-run-hint">
          Every Pokémon's card list is built in. Print details for Pokémon outside the
          demo line are looked up live from TCGdex, which can take a few seconds the first time.
        </p>
        <div class="first-run-actions">
          <button type="button" class="tms-act-btn first-run-demo">Try the demo (Seedot line)</button>
          <button type="button" class="tms-act-btn success first-run-start" disabled>Start tracking</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const box = overlay.querySelector('.first-run-modal');
  const selected = new Set();
  const grid = overlay.querySelector('.first-run-grid');
  const search = overlay.querySelector('.first-run-search');
  const startBtn = overlay.querySelector('.first-run-start');

  function renderGrid() {
    // Names come from data/species.json, so they are escaped like any other data.
    const matches = searchSpecies(state.speciesCatalog, search.value, { native: state.nativeNames });
    grid.innerHTML = matches.length
      ? matches
          .map(
            p => `
      <button type="button" class="first-run-tile${selected.has(p.name) ? ' selected' : ''}" aria-pressed="${selected.has(p.name)}" data-name="${escapeHtml(p.name)}">
        <span class="first-run-tile-name">${escapeHtml(p.name)}</span>
        <span class="first-run-tile-dex">#${p.dex}</span>
      </button>`,
          )
          .join('')
      : '<p class="first-run-empty">No matches.</p>';
  }

  function updateStartBtn() {
    startBtn.disabled = selected.size === 0;
    startBtn.textContent = selected.size ? `Start tracking (${selected.size})` : 'Start tracking';
  }

  grid.addEventListener('click', e => {
    const tile = e.target.closest('.first-run-tile');
    if (!tile) return;
    const name = tile.dataset.name;
    if (selected.has(name)) selected.delete(name);
    else selected.add(name);
    tile.classList.toggle('selected');
    tile.setAttribute('aria-pressed', selected.has(name));
    updateStartBtn();
  });
  search.addEventListener('input', renderGrid);

  function close() {
    overlay.remove();
    leaveDialog(box);
  }
  function finish(pokemonList) {
    state.pokemonList = pokemonList;
    savePoke();
    close();
    onDone();
  }
  function cancel() {
    close();
    onCancel();
  }

  overlay.querySelector('.first-run-close').addEventListener('click', cancel);

  overlay.querySelector('.first-run-demo').addEventListener('click', () => finish([...DEFAULT_POKEMON]));
  startBtn.addEventListener('click', () => {
    if (selected.size) finish([...selected]);
  });

  renderGrid();
  enterDialog(box, cancel, search);
}
