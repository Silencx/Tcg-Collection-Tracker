// =============================================================================
// ui/tick-view.js — the All / Missing / Owned switch of Master set and an open Single set.
//
// It only hides tiles (.tile-out): the totals, the side panel's counts and the print
// sheets go on about the whole list.
//
// A card ticked while Missing is on stays where it is, so a wrong click can be put right.
// The switch then shows ↻, and pressing it again leaves out what no longer belongs. The
// choice is not saved: a page that opens with cards hidden looks like a page with cards lost.
// =============================================================================

import { state } from '../state.js';
import { inTickView } from './prints-model.js';
import { cardIdOf } from './tile.js';
import { el } from './dom.js';

const VIEWS = [
  ['all', 'All', 'Every card'],
  ['missing', 'Missing', 'Only the cards you still need'],
  ['owned', 'Owned', 'Only the cards you have'],
];

/**
 * One mode's switch.
 * @param {object} book the mode's ticks (tile.js)
 * @param {() => void} onPick another view was chosen, or the same one again
 */
export function createTickView(book, onPick) {
  let view = 'all',
    stale = false;
  const box = el('div', 'view-switch');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Which cards to show');
  const buttons = VIEWS.map(([id, label, title]) => {
    const b = el('button', 'view-opt');
    b.type = 'button';
    b.addEventListener('click', () => {
      view = id;
      stale = false;
      paint();
      onPick();
    });
    box.append(b);
    return { b, id, label, title };
  });

  function paint() {
    for (const { b, id, label, title } of buttons) {
      const on = id === view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on && stale ? `${label} ↻` : label;
      b.title = on && stale ? 'You changed ticks since. Press again to update the list.' : title;
    }
  }
  paint();

  const belongs = tile => {
    const cardId = cardIdOf(tile);
    // Without per-print tracking a card is one thing, whatever prints were ticked before.
    const keys = state.printView === 'off' ? [] : book.keysOf(cardId);
    return inTickView(view, book.cards, book.prints, cardId, tile.dataset.print, keys);
  };

  return {
    el: box,
    get view() {
      return view;
    },
    /** Show or hide a tile by the view: a new one, or all of them after a choice. */
    place: tile => void tile.classList.toggle('tile-out', !belongs(tile)),
    /** Ticks changed from elsewhere (an undo, another tab): show what belongs again, hide nothing. */
    reveal(tiles) {
      for (const t of tiles) if (t.classList.contains('tile-out') && belongs(t)) t.classList.remove('tile-out');
      this.touched();
    },
    /** A tick changed while the tiles stay where they are. */
    touched() {
      if (view === 'all' || stale) return;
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
