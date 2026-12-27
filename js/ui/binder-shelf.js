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
import { ask } from './ask.js';
import { el } from './dom.js';

// main.js opens a binder: it has the page's chrome to change with it.
const open = id => document.dispatchEvent(new CustomEvent('tcg:open-binder', { detail: { id } }));

/** "Binder 2", or the first number that is free. */
function nextName(names) {
  for (let n = names.length + 1; ; n++) if (!names.includes(`Binder ${n}`)) return `Binder ${n}`;
}

/** The first one needs no name to tell it apart, so nothing is asked. */
export async function newBinder() {
  const names = binderIds().map(binderName);
  let name = FIRST_NAME;
  if (names.length) {
    const given = await ask.text({ title: 'Name of the new binder', value: nextName(names), max: NAME_MAX, act: 'Create binder' });
    if (given === null) return;
    name = tidyName(given) || nextName(names);
  }
  const id = addBinder({ name });
  if (id) open(id);
}

/** Inline-onclick target too (More): the open binder, without an id. */
export async function renameBinder(id = state.bdId) {
  const name = tidyName(await ask.text({ title: 'Name of the binder', value: binderName(id), max: NAME_MAX, act: 'Rename' }));
  if (name) nameBinder(id, name);
}

/** The same. */
export async function removeBinder(id = state.bdId) {
  const name = binderName(id),
    n = binderTicks(id).cards.size;
  const cards = n ? ` and its ${plural(n, 'card')}` : '';
  const text = `You can undo this until you reload the page.${n ? ' To keep them, back up first.' : ''}`;
  if (!(await ask.confirm({ title: `Delete “${name}”${cards}?`, text, act: 'Delete', danger: true }))) return;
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
    const is = { owned, total, count: total ? `${owned} of ${plural(total, 'card')}` : 'No cards yet' };
    tile.fill({ ...is, srcs: [] });
    list.append(tile.box);
    binderFaces(id, FAN).then(srcs => {
      if (mine === run && binderExists(id)) tile.fill({ ...is, srcs });
    });
  }
  list.append(button('mset-new', '+ New binder', newBinder));
  const intro = shelfIntro('Make your first binder', 'Only the cards you choose, one by one.');
  root.replaceChildren(...(ids.length ? [] : [intro]), list);
}
