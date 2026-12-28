// =============================================================================
// ui/mset-order.js — the order of a master set: newest or oldest sets first, or all its cards
// in one list by picture, name or number. The choice in Sort and filter, and those lists
// themselves. Each set has its own order.
//
// masterset.js draws the sets either way. For one list the finished tiles are
// taken out of their sets and into one grid, so a tile is the same in both, and the Japanese
// and other Asian cards, which come in later, are sorted in when they arrive.
// =============================================================================

import { state } from '../state.js';
import { byPicture, lookOf } from '../api/looks-model.js';
import { loadLooks, looksNow } from '../api/looks.js';
import { cardIdOf } from './tile.js';
import { el } from './dom.js';
import { isFlat, ORDERS, sortCards } from './mset-model.js';
import { record as recordNotice } from './notify.js';

const LABELS = {
  new: 'Newest sets first',
  old: 'Oldest sets first',
  look: 'Same picture together',
  name: 'Name, then number',
  number: 'Number, then name',
};

const dates = new WeakMap(); // tile → when its set came out

/** What an order needs before anything is drawn. Never rejects. */
export async function loadOrder(order) {
  if (order === 'look' && !(await loadLooks()))
    recordNotice(
      "Couldn't load which cards have the same picture, so only languages are together. To retry: reload the page.",
      'banner-amber',
      { once: 'looks-failed' },
    );
}

/** @param {string} order the set's own @param {(order:string) => void} onPick */
export function renderOrderMenu(order, onPick) {
  document.getElementById('ms-order')?.replaceChildren(
    ...ORDERS.map(id => {
      const b = el('button', 'menu-item menu-choice', LABELS[id]);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(id === order));
      b.addEventListener('click', () => id !== order && onPick(id));
      return b;
    }),
  );
  // There are no sets to collapse in one list.
  const collapse = document.getElementById('more-collapse-all');
  if (collapse) collapse.hidden = isFlat(order);
}

/** The set a card is from: its heading is gone. */
function nameSet(tile) {
  const name = state._meta.get(cardIdOf(tile))?.setName;
  if (!name || tile.querySelector('.card-set')) return;
  const line = el('div', 'card-set', name);
  line.title = name;
  tile.querySelector('.card-name').after(line);
}

/**
 * Take every tile on the page into one block, in an order of single cards. Called again when
 * more sets were added.
 * @param {'look'|'name'|'number'} order
 * @param {() => HTMLElement} mkBlock an empty set block
 */
export function gatherCards(container, order, mkBlock) {
  const sets = [...container.querySelectorAll('.set-block:not(.looks-block)')];
  if (!sets.length) return;
  for (const block of sets) {
    const date = Number(block.dataset.date ?? block.dataset.releaseDate) || NaN;
    for (const tile of block.querySelectorAll('.card[data-id]')) {
      dates.set(tile, date);
      nameSet(tile);
    }
  }
  const tiles = [...container.querySelectorAll('.card[data-id]')];
  const cards = tiles.map(tile => {
    const id = cardIdOf(tile);
    const meta = state._meta.get(id);
    return {
      tile,
      date: dates.get(tile),
      look: lookOf(id, looksNow()),
      bare: !meta?.imgSources?.length,
      name: meta?.name.en || '',
      num: meta?.num.replace(/^#—?/, '') || '', // '#—' is a card without one
    };
  });
  let all = container.querySelector('.looks-block');
  if (!all) {
    all = mkBlock();
    all.classList.add('looks-block');
    sets[0].before(all);
  }
  const sorted = order === 'look' ? byPicture(cards, true) : sortCards(cards, order);
  all.querySelector('.cards-grid').append(...sorted.map(c => c.tile));
  container.querySelectorAll('.era-label, .set-block:not(.looks-block)').forEach(n => n.remove());
}
