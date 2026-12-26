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
import { forgetChanges, offerUndo } from './undo.js';

// main.js opens a set: it has the page's chrome to change with it.
const open = id => document.dispatchEvent(new CustomEvent('tcg:open-mset', { detail: { id } }));

function button(cls, text, run) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', run);
  return b;
}

// ── A WHOLE SET ───────────────────────────────────────────────────────────────

export function newMset() {
  openMsetPicker({
    title: 'New master set',
    set: { pokes: [], parts: [] },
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
    `Delete the master set “${name}”${ticks}? Your other sets, Sets and My binder are not changed.\n\n` +
    'You can undo this until you reload the page.' +
    (n ? ' To keep the ticks for later, cancel and make a backup first (More, Back up).' : '');
  if (!confirm(text)) return;
  // What was done in it cannot be undone apart from it any more.
  forgetChanges(book => book.mset === id);
  const was = deleteMset(id);
  offerUndo(`Deleted “${name}”${ticks}`, () => restoreMset(was));
}

// ── THE TILES ─────────────────────────────────────────────────────────────────

const FAN = 3;

function fan(cards) {
  const box = el('span', 'mset-fan');
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < FAN; i++) {
    const place = el('span', 'mset-fan-card');
    const image = cards[i]?.image;
    if (image) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = `${image}/low.webp`;
      img.onerror = () => img.remove();
      place.append(img);
    }
    box.append(place);
  }
  return box;
}

/** Cards you have first: the tile should look like your set. */
function faces(set, ticked) {
  const cards = msetCards(set, ticked).filter(c => c.image);
  return [...cards.filter(c => c.owned), ...cards.filter(c => !c.owned)].slice(0, FAN);
}

function menu(id, name) {
  const box = el('details', 'mset-menu'),
    sum = el('summary', '', '⋯');
  sum.setAttribute('aria-label', `Rename or delete ${name}`);
  const items = el('div', 'mset-menu-items');
  items.append(
    button('menu-item', 'Rename', () => renameMset(id)),
    button('menu-item btn-danger', 'Delete…', () => removeMset(id)),
  );
  box.append(sum, items);
  box.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !box.open) return;
    e.stopPropagation();
    box.open = false;
    sum.focus();
  });
  return box;
}

function fill(face, id) {
  const set = msetOf(id),
    { cards } = msetTicks(id),
    at = msetProgress(set, cards);
  const text = el('span', 'mset-text');
  text.append(el('span', 'mset-name', msetName(set)));
  if (set.name) text.append(el('span', 'mset-of', madeOf(set) || 'Nothing in it yet'));
  if (at?.total) {
    const track = el('span', 'dash-exp-track'),
      done = el('span', 'dash-exp-fill');
    done.style.width = `${at.pct}%`;
    track.append(done);
    text.append(track);
  }
  text.append(el('span', 'mset-count', at ? `${at.owned} of ${plural(at.total, 'card')}` : `${plural(cards.size, 'card')} ticked`));
  face.replaceChildren(fan(faces(set, cards)), text);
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
    const box = el('div', 'mset-tile'),
      face = button('mset-open', null, () => open(id));
    box.append(face, menu(id, msetName(msetOf(id))));
    list.append(box);
    if (fill(face, id)) continue;
    loadProgress(msetOf(id), msetTicks(id).cards).then(() => {
      if (mine === run && msetExists(id)) fill(face, id);
    });
  }
  list.append(button('mset-new', '+ New master set', newMset));
  if (ids.length) {
    root.replaceChildren(list);
    return;
  }
  const intro = el('section', 'dash-panel mset-intro');
  intro.append(
    el('h2', 'dash-panel-title', 'Make your first master set'),
    el(
      'p',
      '',
      'A master set is every card of what you choose, in all sets: a Pokémon, an illustrator, or a theme such as Rocket or Radiant.',
    ),
    el('p', '', 'You can make as many as you like. Each one keeps its own ticks.'),
  );
  root.replaceChildren(intro, list);
}

document.addEventListener('click', e => {
  for (const m of document.querySelectorAll('.mset-menu[open]')) if (!m.contains(e.target)) m.open = false;
});
