// =============================================================================
// ui/list-tools.js — what stands above the cards of an open set, master set or binder: the
// price panel, and the Filters button for the row over it.
//
// The filter is not saved: a
// page that opens with cards hidden looks like a page with cards lost.
//
// @typedef {object} Page  the list it belongs to
// @prop {[label:string, first:string, second:string][]} orders  its two ways
// @prop {() => string} order
// @prop {(order:string) => any} setOrder  draws the page in it
// @prop {() => void} resort  the prices are here, and the order is by price
// @prop {() => Element[]} tiles
// @prop {() => object} view  its All / Missing / Owned switch (tick-view.js)
// @prop {() => string[]} [langs]  the languages it has, when Filters is to offer them
// @prop {() => void} refilter  another filter: place every tile again
// @prop {() => Element} [extra]  the page's own controls in Filters
// =============================================================================

import { state } from '../state.js';
import { button, el } from './dom.js';
import { createFilters } from './filters.js';
import { createPricePanel } from './price-panel.js';
import { printsOn, showRowPrice } from './prints-ui.js';
import { cardIdOf } from './tile.js';

const FUNNEL = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg>';

/** @param {Page} page */
export function createListTools(page) {
  let listId = null;

  const panel = createPricePanel(
    () => {
      if (page.order().startsWith('price')) page.resort();
      fillPrices();
      filters.repaint();
    },
    { on: () => page.view().view === 'unnamed', toggle: () => page.view().toggleUnnamed() },
  );
  const filters = createFilters(page, { canPrice: panel.canPrice, wantPrices: panel.ask, change: changed });
  const open = button('tool-btn filter-btn', null, filters.open);
  const badge = el('span', 'filter-n');
  open.innerHTML = FUNNEL;
  open.append(el('span', 'filter-word', 'Filters'), badge);

  function sync() {
    open.classList.toggle('on', filters.filtering() || page.order() !== page.orders[0][1]);
    const n = filters.count();
    badge.textContent = n || '';
    open.setAttribute('aria-label', n ? `Filters: ${n} on, some cards are hidden` : 'Filters');
  }

  function changed() {
    sync();
    fillPrices();
  }

  /** A price in words, or that it is still to come; nothing with prices off. */
  const said = text => text || (panel.canPrice() ? 'not loaded' : '');

  /** In the list every version has its price; in the grid a card has one while they are sorted by it. */
  function fillPrices() {
    const sorted = !state.listView && page.order().startsWith('price');
    for (const tile of page.tiles()) {
      if (!state.listView) {
        priceOnCard(tile, sorted);
        continue;
      }
      const keys = printsOn(tile).map(p => p.key);
      for (const out of tile.querySelectorAll('.prow-price'))
        showRowPrice(out, said(panel.priceText(cardIdOf(tile), out.dataset.key, keys)));
    }
  }

  function priceOnCard(tile, sorted) {
    let out = tile.querySelector('.card-price');
    if (!sorted) {
      out?.remove();
      return;
    }
    if (!out) tile.append((out = el('div', 'card-price')));
    showRowPrice(out, said(panel.priceText(cardIdOf(tile), tile.dataset.print, filters.keysOf(tile), true)));
  }

  sync();
  return {
    el: panel.el,
    /** The Filters button, for the row that stays. */
    button: open,
    /** Before the tiles of a list are made: another list starts without a filter. */
    begin(id) {
      if (id !== listId) filters.forget();
      else if (page.langs) filters.keepLangs(page.langs());
      listId = id;
      sync();
    },
    /** @param {object|null} list for the price panel, once the tiles are there; null: none is open */
    show(list) {
      panel.show(list);
      if (!list) return;
      if (page.order().startsWith('price')) panel.ask();
      fillPrices();
      filters.repaint();
    },
    /** Ticks changed. */
    sync: panel.sync,
    closeFilters: filters.close,
    get filtering() {
      return filters.filtering();
    },
    /** Does a tile pass Filters? */
    fits: filters.fits,
    /** For Tick all: the versions a card's tile is about while some are chosen in Filters; else null. */
    about: () => (filters.byKind() ? filters.keysOf : null),
    /** For the order: a card at the cheapest of the versions chosen in Filters. @returns {number|null} */
    priceOfTile: tile => panel.priceOf(cardIdOf(tile), tile.dataset.print, filters.keysOf(tile)),
  };
}
