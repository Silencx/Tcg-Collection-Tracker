// =============================================================================
// ui/mset-order.js — the order of a master set: newest or oldest sets first, or cards with the
// same picture next to each other. The choice in More, and that last order itself. Each set
// has its own.
//
// masterset.js draws the sets either way. For the order by picture the finished tiles are
// taken out of their sets and into one grid, so a tile is the same in both, and the Japanese
// and other Asian cards, which come in later, are sorted in when they arrive.
// =============================================================================

import { state } from '../state.js';
import { byPicture, lookOf } from '../api/looks-model.js';
import { loadLooks, looksNow } from '../api/looks.js';
import { cardIdOf } from './tile.js';
import { el } from './dom.js';
import { ORDERS } from './mset-model.js';
import { record as recordNotice } from './notify.js';

const LABELS = { new: 'Newest sets first', old: 'Oldest sets first', look: 'Same picture together' };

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
  // There are no sets to collapse in the order by picture.
  const collapse = document.getElementById('more-collapse-all');
  if (collapse) collapse.hidden = order === 'look';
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
 * Take every tile on the page into one block, in the order by picture. Called again when more
 * sets were added.
 * @param {() => HTMLElement} mkBlock an empty set block
 */
export function gatherByPicture(container, mkBlock) {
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
    return { tile, date: dates.get(tile), look: lookOf(id, looksNow()), bare: !state._meta.get(id)?.imgSources?.length };
  });
  let all = container.querySelector('.looks-block');
  if (!all) {
    all = mkBlock();
    all.classList.add('looks-block');
    sets[0].before(all);
  }
  all.querySelector('.cards-grid').append(...byPicture(cards, true).map(c => c.tile));
  container.querySelectorAll('.era-label, .set-block:not(.looks-block)').forEach(n => n.remove());
}
