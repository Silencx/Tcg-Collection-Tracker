// =============================================================================
// ui/tick-view.js — the All / Missing / Owned switch of Master sets, an open set and My binder.
//
// It only hides tiles (.tile-out): the totals, the side panel's counts and the print
// sheets go on about the whole list.
//
// A card ticked while Missing is on stays where it is, so a wrong click can be put right.
// The switch then shows ↻, and pressing it again leaves out what no longer belongs. The
// choice is not saved: a page that opens with cards hidden looks like a page with cards lost.
//
// A fourth view has no button here: 'unnamed', the cards you have without a version. The line
// about them above the cards turns it on and off (price-panel.js).
// =============================================================================

import { state } from '../state.js';
import { inTickView } from './prints-model.js';
import { cardIdOf } from './tile.js';
import { el } from './dom.js';

const VIEWS = [
  ['all', 'All', 'Every card'],
  ['missing', 'Missing', 'Only the cards you miss'],
  ['owned', 'Owned', 'Only the cards you have'],
];

/**
 * One mode's switch.
 * @param {object} book the mode's ticks (tile.js); with `inView(view, cardId, key)` when it
 *   has a rule of its own for what is missing
 * @param {() => void} onPick another view was chosen, or the same one again
 * @param {(tile:Element, seen:(key?:string) => boolean) => boolean} [fits] does it pass Filters too
 *   (list-tools.js)? `seen`: is this version of it in the view
 */
export function createTickView(book, onPick, fits = (tile, seen) => seen(tile.dataset.print)) {
  let view = 'all',
    stale = false,
    left = null; // how many are missing, in what the page counts
  const box = el('div', 'view-switch');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Which cards to show');
  const buttons = VIEWS.map(([id, label, title]) => {
    const b = el('button', 'view-opt');
    b.type = 'button';
    b.addEventListener('click', () => pick(id));
    box.append(b);
    return { b, id, label, title };
  });

  /** Just the card knows no versions, and so no cards without one. */
  const now = () => (view === 'unnamed' && state.printView === 'off' ? 'all' : view);

  function pick(next) {
    view = next;
    stale = false;
    paint();
    onPick();
  }

  function paint() {
    for (const { b, id, label, title } of buttons) {
      const on = id === now();
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on && stale ? `${label} ↻` : label;
      if (id === 'missing' && left !== null) b.append(' ', el('small', '', String(left)));
      b.title = on && stale ? 'You changed ticks since. Press again to update the list.' : title;
    }
  }
  paint();

  const keysOf = cardId => (state.printView === 'off' ? [] : book.keysOf(cardId));

  // Without per-print tracking a card is one thing, whatever prints were ticked before.
  const inView = book.inView || ((v, cardId, key) => inTickView(v, book.cards, book.prints, cardId, key, keysOf(cardId)));
  const belongs = tile => fits(tile, key => inView(now(), cardIdOf(tile), key));

  return {
    el: box,
    get view() {
      return now();
    },
    /** Choose a view from elsewhere (Home). The tiles follow when they are drawn or placed. */
    set(next) {
      view = next;
      stale = false;
      paint();
    },
    /** Only the cards without a version, or all again. */
    toggleUnnamed: () => pick(now() === 'unnamed' ? 'all' : 'unnamed'),
    /** For the number at Missing: what the panel above the cards counts. */
    count({ have, total }) {
      left = total - have;
      paint();
    },
    isOwned: cardId => inView('owned', cardId),
    /** Owned, with a version of it missing. */
    isPartly: cardId => inView('missing', cardId) && inView('owned', cardId),
    /** Show or hide a tile by the view: a new one, or all of them after a choice. */
    place: tile => void tile.classList.toggle('tile-out', !belongs(tile)),
    /** Ticks changed from elsewhere (an undo, another tab): show what belongs again, hide nothing. */
    reveal(tiles) {
      let stays = false; // a tile on the page that the view would leave out
      for (const t of tiles) {
        if (belongs(t)) t.classList.remove('tile-out');
        else if (!t.classList.contains('tile-out')) stays = true;
      }
      if (stays) this.touched();
    },
    /** A tick changed while the tiles stay where they are. */
    touched() {
      if (now() === 'all' || stale) return;
      stale = true;
      paint();
    },
    reset() {
      view = 'all';
      stale = false;
      paint();
    },
  };
}
