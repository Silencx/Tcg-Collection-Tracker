// =============================================================================
// ui/undo.js — the bar that takes a bulk tick or untick back.
//
// Every button that changes many ticks at once goes through bulkTicks: Tick all, a set's
// "☑ Set", True master set's include/exclude all, and the Clear buttons. It keeps what the
// change did (ticks-model.js), newest last, so Tick all followed by Untick all can be
// undone twice, back to the few cards ticked before.
//
// The bar has no timer: it goes when it is dismissed, when everything is undone, or when
// another page or list opens (main.js). Undo then means what you see, never something in a
// list you have left.
// =============================================================================

import { changeLabel, copyTicks, revertTicks, ticksChanged } from '../ticks-model.js';

const KEEP = 20;
let changes = []; // [{ text, back(), book? }], oldest first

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
  return keep({
    book,
    text,
    back() {
      revertTicks(book, change);
      save();
    },
  });
}

/** Offer the way back of something that is no list of ticks: a deleted Master set. `back` gives null when it could not. */
export const offerUndo = (text, back) => keep({ text, back });

function keep(entry) {
  changes = [...changes, entry].slice(-KEEP);
  show();
  return entry;
}

/** Another page or list opened, or the bar was dismissed: nothing is left to undo. */
export function forgetUndo() {
  changes = [];
  show();
}

/** The list `isGone` says yes to was deleted: what was done in it cannot be undone any more. */
export function forgetChanges(isGone) {
  changes = changes.filter(c => !c.book || !isGone(c.book));
  show();
}

/** Take one change back without the bar: a double click was not meant as a click. */
export function takeBack(entry) {
  changes = changes.filter(c => c !== entry);
  entry.back();
  show();
}

function undo() {
  const last = changes.pop();
  if (!last) return;
  if (last.back() === null) changes.push(last); // no room to put it back: it can still be tried again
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
  el.querySelector('#undo-close').addEventListener('click', forgetUndo);
}
