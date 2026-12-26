// =============================================================================
// ui/binder-shelf.js — the page with all your binders: a tile for each, and what can be done
// with a whole binder: make, rename, delete. As mset-shelf.js, for binders.
//
// Every binder is a collection of its own, so nothing here adds them up.
// =============================================================================

import { state, addBinder, binderTicks, deleteBinder, nameBinder, restoreBinder } from '../state.js';
import { FIRST_NAME, binderExists, binderIds, binderName } from '../binders.js';
import { plural } from './dashboard-model.js';
import { binderFaces } from './binder.js';
import { NAME_MAX, tidyName } from './mset-model.js';
import { FAN, button, mkShelfTile, shelfIntro } from './shelf.js';
import { countBinder } from './tms.js';
import { forgetChanges, offerUndo } from './undo.js';
import { el } from './dom.js';

// main.js opens a binder: it has the page's chrome to change with it.
const open = id => document.dispatchEvent(new CustomEvent('tcg:open-binder', { detail: { id } }));

/** "Binder 2", or the first number that is free. */
function nextName(names) {
  for (let n = names.length + 1; ; n++) if (!names.includes(`Binder ${n}`)) return `Binder ${n}`;
}

/** The first one needs no name to tell it apart, so nothing is asked. */
export function newBinder() {
  const names = binderIds().map(binderName);
  let name = FIRST_NAME;
  if (names.length) {
    const given = prompt(`Name of the new binder, at most ${NAME_MAX} letters:`, nextName(names));
    if (given === null) return;
    name = tidyName(given) || nextName(names);
  }
  const id = addBinder({ name });
  if (id) open(id);
}

/** Inline-onclick target too (More): the open binder, without an id. */
export function renameBinder(id = state.bdId) {
  const name = tidyName(prompt(`Name of this binder, at most ${NAME_MAX} letters:`, binderName(id)));
  if (name) nameBinder(id, name);
}

/** The same. */
export function removeBinder(id = state.bdId) {
  const name = binderName(id),
    n = binderTicks(id).cards.size;
  const cards = n ? ` and the ${plural(n, 'card')} you chose for it` : '';
  const text =
    `Delete the binder “${name}”${cards}? Your other binders, Sets and Master sets are not changed.\n\n` +
    'You can undo this until you reload the page.' +
    (n ? ' To keep them for later, cancel and make a backup first (More, Back up).' : '');
  if (!confirm(text)) return;
  // What was done in it cannot be undone apart from it any more.
  forgetChanges(book => book.binder === id);
  const was = deleteBinder(id);
  offerUndo(`Deleted “${name}”`, () => restoreBinder(was));
}

let run = 0;

/** Draw the page. The pictures follow when the list of scans we host is loaded. */
export function renderBinderShelf() {
  const root = document.getElementById('bd-shelf');
  if (!root) return;
  const mine = ++run,
    ids = binderIds();
  const list = el('div', 'mset-shelf');
  for (const id of ids) {
    const tile = mkShelfTile(binderName(id), { open: () => open(id), rename: () => renameBinder(id), remove: () => removeBinder(id) });
    const { owned, total } = countBinder(id);
    const is = { owned, total, count: total ? `${owned} of ${plural(total, 'card')}` : 'No cards chosen yet' };
    tile.fill({ ...is, srcs: [] });
    list.append(tile.box);
    binderFaces(id, FAN).then(srcs => {
      if (mine === run && binderExists(id)) tile.fill({ ...is, srcs });
    });
  }
  list.append(button('mset-new', '+ New binder', newBinder));
  const intro = shelfIntro(
    'Make your first binder',
    'A binder has only the cards you choose yourself, one by one. Then you tick the ones you have.',
    'You can make as many as you like. Each one keeps its own cards and ticks.',
  );
  root.replaceChildren(...(ids.length ? [] : [intro]), list);
}
