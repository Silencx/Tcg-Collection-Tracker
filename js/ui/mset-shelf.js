// =============================================================================
// ui/mset-shelf.js — the page with all your Master sets: a tile for each, and what can be done
// with a whole set: make, rename, delete.
//
// Every set is a collection of its own, so nothing here adds them up.
// =============================================================================

import { state, addMset, changeMset, deleteMset, msetOf, msetTicks, restoreMset } from '../state.js';
import { msetExists, msetIds } from '../msets.js';
import { el } from './dom.js';
import { plural } from './dashboard-model.js';
import { NAME_MAX, madeOf, msetName, tidyName } from './mset-model.js';
import { openMsetPicker } from './mset-picker.js';
import { loadProgress, msetCards, msetProgress } from './mset-progress.js';
import { FAN, button, mkShelfTile, shelfIntro } from './shelf.js';
import { forgetChanges, offerUndo } from './undo.js';

// main.js opens a set: it has the page's chrome to change with it.
const open = id => document.dispatchEvent(new CustomEvent('tcg:open-mset', { detail: { id } }));

// ── A WHOLE SET ───────────────────────────────────────────────────────────────

export function newMset() {
  openMsetPicker({
    title: 'New master set',
    set: { pokes: [], parts: [], cameos: false },
    onCreate(set) {
      // In the languages of the set you were in: who collects in German does so in the next one.
      const langs = msetExists(state.msId) ? [...state.activeLangs] : ['EN'];
      const id = addMset({ ...set, langs });
      if (id) open(id);
    },
  });
}

/** Inline-onclick target too (More): the open set, without an id. */
export function renameMset(id = state.msId) {
  const set = msetOf(id);
  const given = prompt(`Name of this master set, at most ${NAME_MAX} letters. Leave it empty to call it after what is in it.`, set.name);
  if (given !== null) changeMset(id, { name: tidyName(given) });
}

/** The same. */
export function removeMset(id = state.msId) {
  const name = msetName(msetOf(id)),
    n = msetTicks(id).cards.size;
  const ticks = n ? ` and its ${plural(n, 'tick')}` : '';
  const text =
    `Delete the master set “${name}”${ticks}? Your other sets, Sets and your binders are not changed.\n\n` +
    'You can undo this until you reload the page.' +
    (n ? ' To keep the ticks for later, cancel and make a backup first (More, Back up).' : '');
  if (!confirm(text)) return;
  // What was done in it cannot be undone apart from it any more.
  forgetChanges(book => book.mset === id);
  const was = deleteMset(id);
  offerUndo(`Deleted “${name}”${ticks}`, () => restoreMset(was));
}

// ── THE TILES ─────────────────────────────────────────────────────────────────

/** Cards you have first: the tile should look like your set. */
function faces(set, ticked) {
  const cards = msetCards(set, ticked).filter(c => c.image);
  return [...cards.filter(c => c.owned), ...cards.filter(c => !c.owned)].slice(0, FAN).map(c => `${c.image}/low.webp`);
}

/** @returns {boolean} whether its total is known */
function fillTile(tile, id) {
  const set = msetOf(id),
    { cards } = msetTicks(id),
    at = msetProgress(set, cards);
  tile.fill({
    srcs: faces(set, cards),
    of: set.name && (madeOf(set) || 'Nothing in it yet'),
    owned: at?.owned,
    total: at?.total,
    count: at ? `${at.owned} of ${plural(at.total, 'card')}` : `${plural(cards.size, 'card')} ticked`,
  });
  return !!at;
}

let run = 0;

/** Draw the page. The totals and pictures follow when a set's cards are loaded. */
export function renderShelf() {
  const root = document.getElementById('ms-shelf');
  if (!root) return;
  const mine = ++run,
    ids = msetIds();
  const list = el('div', 'mset-shelf');
  for (const id of ids) {
    const tile = mkShelfTile(msetName(msetOf(id)), { open: () => open(id), rename: () => renameMset(id), remove: () => removeMset(id) });
    list.append(tile.box);
    if (fillTile(tile, id)) continue;
    loadProgress(msetOf(id), msetTicks(id).cards).then(() => {
      if (mine === run && msetExists(id)) fillTile(tile, id);
    });
  }
  list.append(button('mset-new', '+ New master set', newMset));
  const intro = shelfIntro(
    'Make your first master set',
    'A master set is every card of what you choose, in all sets: a Pokémon, an illustrator, or a theme such as Rocket or Radiant.',
    'You can make as many as you like. Each one keeps its own ticks.',
  );
  root.replaceChildren(...(ids.length ? [] : [intro]), list);
}
