// =============================================================================
// ui/tick-view.js — the All / Missing / Owned switch of Master sets, an open set and My binder.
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
  ['missing', 'Missing', 'Only the cards you miss'],
  ['owned', 'Owned', 'Only the cards you have'],
];

/**
 * One mode's switch.
 * @param {object} book the mode's ticks (tile.js); with `inView(view, cardId, key)` when it
 *   has a rule of its own for what is missing
 * @param {() => void} onPick another view was chosen, or the same one again
 */
export function createTickView(book, onPick) {
  let view = 'all',
    stale = false,
    counts = null; // {all, missing, owned}, in cards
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
      if (counts) b.append(' ', countOf(id));
      b.title = on && stale ? 'You changed ticks since. Press again to update the list.' : title;
    }
  }
  function countOf(id) {
    const { partly = 0 } = counts;
    if (id !== 'missing' || !partly) return el('small', '', String(counts[id]));
    const small = el('small', '', String(counts.missing - partly));
    small.append(' ', el('span', 'view-partly', `+${partly} partly`));
    return small;
  }
  paint();

  const keysOf = cardId => (state.printView === 'off' ? [] : book.keysOf(cardId));

  // Without per-print tracking a card is one thing, whatever prints were ticked before.
  const inView = book.inView || ((v, cardId, key) => inTickView(v, book.cards, book.prints, cardId, key, keysOf(cardId)));
  const belongs = tile => inView(view, cardIdOf(tile), tile.dataset.print);

  return {
    el: box,
    get view() {
      return view;
    },
    /** Choose a view from elsewhere (Home). The tiles follow when they are drawn or placed. */
    set(next) {
      view = next;
      stale = false;
      paint();
    },
    /** The numbers on the switch. `partly`: cards you have, but not in every version. They are shown
     *  under Missing too, so they are named apart, or missing and owned would be more than all. */
    count(next) {
      counts = next;
      paint();
    },
    isMissing: cardId => inView('missing', cardId),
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
