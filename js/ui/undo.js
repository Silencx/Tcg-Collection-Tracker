// =============================================================================
// ui/undo.js — the bar that takes a bulk tick or untick back.
//
// Every button that changes many ticks at once goes through bulkTicks: Select all, a set's
// "☑ Set", True master set's include/exclude all, and the Clear buttons. It keeps what the
// change did (ticks-model.js), newest last, so Select all followed by Deselect all can be
// undone twice, back to the few cards ticked before.
//
// The bar has no timer: it goes when it is dismissed or everything is undone. The changes
// are kept for this page only; a reload forgets them.
// =============================================================================

import { changeLabel, copyTicks, revertTicks, ticksChanged } from '../ticks-model.js';

const KEEP = 20;
let changes = []; // [{ book, change, text, save }], oldest first

const bar = () => document.getElementById('undo-bar');

/**
 * Run `mutate`, which changes many ticks of `book` at once, and offer to undo it.
 * @param {object} book a mode's ticks (tile.js); read again on undo. My binder's also has
 *   `owned`, taken back in the same step, and `words` for "My binder: added 3 cards"
 * @param {string} where the checklist or set, for the bar's text
 * @param {() => void} save writes both of the book's lists
 * @param {() => void} mutate
 * @returns {object|null} for takeBack; null when nothing changed
 */
export function bulkTicks(book, where, save, mutate) {
  const before = copyTicks(book);
  mutate();
  const change = ticksChanged(before, book);
  if (!change) return null;
  save();
  const text = book.words ? `${where}: ${changeLabel(change, book.words)}` : `${changeLabel(change)} in ${where}`;
  const entry = { book, change, save, text };
  changes = [...changes, entry].slice(-KEEP);
  show();
  return entry;
}

/** Take one change back without the bar: a double click was not meant as a click. */
export function takeBack(entry) {
  changes = changes.filter(c => c !== entry);
  revertTicks(entry.book, entry.change);
  entry.save();
  show();
}

function undo() {
  const last = changes.pop();
  if (!last) return;
  revertTicks(last.book, last.change);
  last.save();
  show();
  // The mode on screen repaints itself; the others do when they are opened (main.js).
  document.dispatchEvent(new CustomEvent('tcg:ticks-synced'));
}

function show() {
  const el = bar();
  if (!el) return;
  const last = changes.at(-1);
  el.hidden = !last;
  el.querySelector('#undo-text').textContent = last?.text || '';
}

/** Wire the bar. Called once at boot. */
export function initUndo() {
  const el = bar();
  if (!el) return;
  el.querySelector('#undo-btn').addEventListener('click', undo);
  el.querySelector('#undo-close').addEventListener('click', () => {
    changes = [];
    show();
  });
  // It stands on top of Single set's status bar, which grows when "Set total" opens.
  const status = document.getElementById('set-status-bar');
  if (status && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => document.documentElement.style.setProperty('--status-h', `${status.offsetHeight}px`)).observe(status);
  }
}
