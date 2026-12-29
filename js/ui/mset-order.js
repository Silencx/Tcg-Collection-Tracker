// =============================================================================
// ui/mset-order.js — the order of a master set: newest or oldest sets first, or all its cards
// in one list by name, number, Pokédex number or price. The same pictures can stand together in each of them, also
// in one list. Filters has the choices (list-tools.js); this makes those lists. Each set has its own order.
//
// masterset.js draws the sets either way. For one list the finished tiles are
// taken out of their sets and into one grid, so a tile is the same in both, and the Japanese
// and other Asian cards, which come in later, are sorted in when they arrive.
// =============================================================================

import { state } from '../state.js';
import { dexFinder } from '../api/match-model.js';
import { byPicture, lookOf, samePictures } from '../api/looks-model.js';
import { loadLooks, looksNow } from '../api/looks.js';
import { cardIdOf } from './tile.js';
import { el } from './dom.js';
import { byOf, hasLook, sortCards } from './mset-model.js';
import { record as recordNotice } from './notify.js';

const dates = new WeakMap(); // tile → when its set came out

/** What an order needs before anything is drawn. Never rejects. */
export async function loadOrder(order) {
  if (hasLook(order) && !(await loadLooks()))
    recordNotice(
      "Couldn't load which cards have the same picture, so only languages are together. To retry: reload the page.",
      'banner-amber',
      { once: 'looks-failed' },
    );
}

/** The set a card is from: its heading is gone. */
function nameSet(tile) {
  const name = state._meta.get(cardIdOf(tile))?.setName;
  if (!name || tile.querySelector('.card-set')) return;
  const line = el('div', 'card-set', name);
  line.title = name;
  tile.querySelector('.card-name').after(line);
}

function inOrder(cards, order) {
  const by = byOf(order);
  if (by === 'new' || by === 'old') return byPicture(cards, by === 'new');
  const sorted = sortCards(cards, by);
  return hasLook(order) ? samePictures(sorted) : sorted;
}

/**
 * Take every tile on the page into one block, in an order of single cards. Called again when
 * more sets were added.
 * @param {import('./mset-model.js').Order} order one of single cards
 * @param {() => HTMLElement} mkBlock an empty set block
 * @param {(tile:HTMLElement) => number|null} priceOf
 */
export function gatherCards(container, order, mkBlock, priceOf) {
  const sets = [...container.querySelectorAll('.set-block:not(.looks-block)')];
  let all = container.querySelector('.looks-block');
  if (!sets.length && !all) return;
  for (const block of sets) {
    const date = Number(block.dataset.date ?? block.dataset.releaseDate) || NaN;
    for (const tile of block.querySelectorAll('.card[data-id]')) {
      dates.set(tile, date);
      nameSet(tile);
    }
  }
  const by = byOf(order);
  const tiles = [...container.querySelectorAll('.card[data-id]')];
  const dexOf = by.startsWith('dex') ? dexFinder(state.speciesCatalog) : () => null;
  const cards = tiles.map(tile => {
    const id = cardIdOf(tile);
    const meta = state._meta.get(id);
    return {
      tile,
      date: dates.get(tile),
      look: lookOf(id, looksNow()),
      bare: !meta?.imgSources?.length,
      name: meta?.name.en || '',
      dex: dexOf(meta?.name.en),
      price: by.startsWith('price') ? priceOf(tile) : null,
      num: meta?.num.replace(/^#—?/, '') || '', // '#—' is a card without one
    };
  });
  if (!all) {
    all = mkBlock();
    all.classList.add('looks-block');
    sets[0].before(all);
  }
  all.querySelector('.cards-grid').append(...inOrder(cards, order).map(c => c.tile));
  container.querySelectorAll('.era-label, .set-block:not(.looks-block)').forEach(n => n.remove());
}
