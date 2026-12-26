// =============================================================================
// ui/mset-order.js — a master set's two orders: set by set, or cards with the same picture next
// to each other. The switch above the cards, and the second order itself.
//
// masterset.js draws the sets either way. For the order by picture the finished tiles are
// taken out of their sets and into one grid, so a tile is the same in both, and the Japanese
// and other Asian cards, which come in later, are sorted in when they arrive.
// =============================================================================

import { state, saveMsetOrder } from '../state.js';
import { byPicture, lookOf } from '../api/looks-model.js';
import { loadLooks, looksNow } from '../api/looks.js';
import { cardIdOf } from './tile.js';
import { el } from './dom.js';
import { record as recordNotice } from './notify.js';

const ORDERS = [
  [false, 'Per set', 'Every set under its own heading'],
  [true, 'Same picture together', 'One page, with the cards that have the same picture next to each other'],
];

const dates = new WeakMap(); // tile → when its set came out

/** What the order needs before anything is drawn. Never rejects. */
export async function loadOrder() {
  if (state.msByLook && !(await loadLooks()))
    recordNotice(
      "Couldn't load which cards have the same picture, so only languages are together. To retry: reload the page.",
      'banner-amber',
      { once: 'looks-failed' },
    );
}

/** @param {() => void} onPick the other order was chosen, and can be drawn */
export function renderOrderSwitch(onPick) {
  const slot = document.getElementById('ms-order');
  if (!slot) return;
  const box = el('div', 'view-switch');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Order of the cards');
  for (const [byLook, label, title] of ORDERS) {
    const on = state.msByLook === byLook,
      b = el('button', on ? 'view-opt active' : 'view-opt', label);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', async () => {
      if (state.msByLook === byLook) return;
      state.msByLook = byLook;
      saveMsetOrder();
      renderOrderSwitch(onPick);
      slot.querySelector('.active').focus({ preventScroll: true });
      await loadOrder();
      if (state.msByLook === byLook) onPick();
    });
    box.append(b);
  }
  slot.replaceChildren(box);
  // There are no sets to collapse in the other order.
  const collapse = document.getElementById('more-collapse-all');
  if (collapse) collapse.hidden = state.msByLook;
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
  const cards = tiles.map(tile => ({ tile, date: dates.get(tile), look: lookOf(cardIdOf(tile), looksNow()) }));
  let all = container.querySelector('.looks-block');
  if (!all) {
    all = mkBlock();
    all.classList.add('looks-block');
    sets[0].before(all);
  }
  all.querySelector('.cards-grid').append(...byPicture(cards, state.sortDesc).map(c => c.tile));
  container.querySelectorAll('.era-label, .set-block:not(.looks-block)').forEach(n => n.remove());
}
