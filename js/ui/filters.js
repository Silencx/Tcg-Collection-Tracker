// =============================================================================
// ui/filters.js — the Filters window of an open set, master set or binder: the order of its
// cards, and which versions and languages you see. All, Missing and Owned stay in the bar (tick-view.js).
// The page's part is a `Page`, see list-tools.js.
// =============================================================================

import { state } from '../state.js';
import { button, el } from './dom.js';
import { langChoice } from './lang-choice.js';
import { showModal } from './pickers.js';
import { VERSION_KINDS, fitsVersions, versionKind } from './prints-model.js';
import { markIcon, printsOn, versionKeys } from './prints-ui.js';
import { cardIdOf } from './tile.js';

/** One choice in Filters. `id` is what gets the focus back after a repaint. */
function pill(id, text, on, press) {
  const b = button('filter-pill-btn', text, press);
  b.dataset.pill = id;
  b.setAttribute('aria-pressed', String(on));
  return b;
}

const heading = text => el('h3', 'filter-head', text);
/** What the two ways of an order are called: its first, and that turned around. */
const WAYS = { Set: ['newest first', 'oldest first'], Name: ['A to Z', 'Z to A'] };
const NUMBERS = ['low to high', 'high to low'];

/** The order part: the chosen one turns around when it is pressed again. @param {(order:string) => void} pick */
function sortPart(page, canPrice, pick) {
  const now = page.order(),
    pills = el('div', 'filter-pills-row');
  const orders = page.orders.filter(([label]) => label !== 'Price' || canPrice());
  pills.dataset.n = orders.length;
  for (const [label, first, second] of orders) {
    const on = now === first || now === second;
    const b = pill(label, label, on, () => pick(now === first ? second : first));
    if (on) {
      const [one, other] = WAYS[label] || NUMBERS;
      const down = label === 'Set' ? now === first : now === second;
      const arrow = el('span', 'filter-way', down ? '↓' : '↑');
      arrow.setAttribute('aria-hidden', 'true');
      b.append(arrow);
      b.setAttribute('aria-label', `${label}, ${now === first ? one : other}`);
      b.title = `${now === first ? one : other}. Press again to turn it around`.replace(/^./, c => c.toUpperCase());
    }
    pills.append(b);
  }
  return [heading('Sort by'), pills];
}

/** The versions part, when there is something to choose. @param {Set<string>} kinds the chosen ones */
function versionPart(page, kinds, changed) {
  const there = new Set(page.tiles().flatMap(t => (t.dataset.kinds || '').split(' ')));
  const offered = VERSION_KINDS.filter(([kind]) => there.has(kind) || kinds.has(kind));
  if (state.printView === 'off' || (offered.length < 2 && !kinds.size)) return [];
  const pills = el('div', 'filter-pills-row');
  pills.dataset.n = 2; // side by side
  for (const [kind, label] of offered) {
    const b = pill(kind, label, kinds.has(kind), () => {
      if (!kinds.delete(kind)) kinds.add(kind);
      changed();
    });
    markIcon(b, { key: kind });
    pills.append(b);
  }
  return [heading('Versions'), pills];
}

/** The languages part. Only what the list has can be chosen. @param {Set<string>} langs the chosen ones */
function langPart(page, langs, changed) {
  const among = page.langs?.();
  if (!among) return [];
  const choice = langChoice(next => {
    langs.clear();
    next.forEach(l => langs.add(l));
    changed();
  }, among);
  choice.sync({ langs: [...langs] });
  return [choice.row];
}

const shownCards = page =>
  new Set(
    page
      .tiles()
      .filter(t => !t.classList.contains('tile-out'))
      .map(cardIdOf),
  ).size;

/**
 * @param {import('./list-tools.js').Page} page
 * @param {object} on
 * @param {() => boolean} on.canPrice
 * @param {() => void} on.wantPrices the order is by price
 * @param {() => void} on.change another order or filter
 */
export function createFilters(page, { canPrice, wantPrices, change }) {
  const kinds = new Set(); // the chosen versions; none: every card
  const langs = new Set(); // the same for languages
  let modal = null;
  const byKind = () => kinds.size > 0 && state.printView !== 'off';
  const filtering = () => byKind() || langs.size > 0;

  async function sortBy(order) {
    if (order.startsWith('price')) wantPrices();
    await page.setOrder(order);
    change();
    modal?.repaint();
  }

  function refilter() {
    page.refilter();
    if (page.order().startsWith('price')) page.resort(); // by the price of the chosen version
    change();
    modal?.repaint();
  }

  function forget() {
    kinds.clear();
    langs.clear();
  }

  async function clear() {
    forget();
    refilter();
    const usual = page.orders[0][1];
    if (page.order() !== usual) await sortBy(usual);
  }

  function open() {
    const extra = page.extra?.(),
      home = extra?.parentNode; // it is the page's own, and goes back when this closes
    let done;
    modal = showModal({
      title: 'Filters',
      cls: 'filters',
      paint(_q, body) {
        const at = document.activeElement?.dataset?.pill;
        // `extra` stays where it is: taken out and put back it would lose the focus.
        for (const node of [...body.children]) if (node !== extra) node.remove();
        body.prepend(...sortPart(page, canPrice, sortBy), ...versionPart(page, kinds, refilter), ...langPart(page, langs, refilter));
        if (extra && extra.parentNode !== body) body.append(extra);
        if (at) [...body.querySelectorAll('[data-pill]')].find(b => b.dataset.pill === at)?.focus({ preventScroll: true });
        const n = shownCards(page);
        if (done) done.textContent = `Show ${n} card${n === 1 ? '' : 's'}`;
      },
      foot(foot) {
        done = button('btn-main', '', () => modal?.close());
        foot.append(button('btn-plain', 'Clear', clear), done);
      },
      onClose() {
        home?.append(extra);
        modal = null;
      },
    });
  }

  return {
    open,
    close: () => modal?.close(),
    repaint: () => modal?.repaint(),
    forget,
    /** The list has other languages now: one that is gone would hide every card. */
    keepLangs(there) {
      for (const l of langs) if (!there.includes(l)) langs.delete(l);
    },
    /** How many are chosen. */
    count: () => (byKind() ? kinds.size : 0) + langs.size,
    filtering,
    byKind,
    /**
     * Is the tile, or one of its versions, both chosen here and in the page's view?
     * @param {(key?:string) => boolean} seen is this version in the view? Without a key: the card
     */
    fits: (tile, seen) =>
      (!langs.size || langs.has(tile.dataset.lang)) &&
      fitsVersions(
        byKind() ? kinds : new Set(),
        { keys: versionKeys(tile), kinds: (tile.dataset.kinds || '').split(' '), print: tile.dataset.print },
        seen,
      ),
    /** The versions a tile is about now: the chosen ones, or all. */
    keysOf(tile) {
      const keys = printsOn(tile).map(p => p.key);
      return byKind() ? keys.filter(k => kinds.has(versionKind(k))) : keys;
    },
  };
}
