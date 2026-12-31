// =============================================================================
// ui/price-panel.js — above the cards of an open set, master set or binder: how many you
// have, and what those are worth. A click on the price opens the window with the rest, such
// as what the missing ones cost.
//
// The page that owns the list says what is in it (a `List`); the panel reads the prices and
// draws. TCGdex has no price list per set, so a total reads every card once: a few at a time,
// remembered for an hour (api/prices.js), and by itself only for a list of up to MAX_UNASKED.
// Both markets come in the same answers, so a tick or another price only adds up again.
// Nothing is stored.
//
// @typedef {object} List
// @prop {string} id      the same list again keeps what was read
// @prop {string} name
// @prop {{id:string, keys:string[]}[]} cards  every card once, with its print keys
// @prop {boolean} [ownSet]  see priceRefs
// @prop {() => {have:number, total:number, unit:'card'|'version', unnamed:number}} count  `unnamed`:
//   the cards you have without a version, where versions are counted
// @prop {() => {have:number, total:number, partly:number}} [ofCards]  the same in cards, for the
//   window; `partly`: those you have, but not in every version
// @prop {() => {id:string, keys:string[]}[]} missing
// @prop {boolean} [byPlace]  `missing` and the totals are in what `count` counts, not in cards (a binder)
// @prop {(prices:Map) => object} totals  setTotals or placeTotals
// @prop {(id:string) => object|null} meta  a card's display data, as the preview takes it
// =============================================================================

import { state } from '../state.js';
import { metaSources } from '../api/img-cache.js';
import { MARKETS, formatPrice, formatTotal, priceName } from '../api/prices-model.js';
import { KEEP_MS, getSetPriceDetails } from '../api/prices.js';
import { button, el } from './dom.js';
import { showModal } from './pickers.js';
import { languageNote } from './prices.js';
import { cheapestOf, dearest, dearestOf, lookups, pricesByPrint } from './set-total-model.js';
import { mkArt } from './tile.js';

const MAX_UNASKED = 300;

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const noPrice = (n, one) => `${count(n, one)} ${n === 1 ? 'has' : 'have'} no price`;
const money = n => formatPrice(n, state.priceCur);
const total = n => formatTotal(n, state.priceCur);

/** The most expensive missing cards, each with its picture and price. */
function dearCards(list, dear) {
  const box = el('div', 'dear-cards');
  for (const { id, amount } of dear) {
    const m = list.meta(id);
    if (!m) continue;
    const card = { symSrc: m.symSrc, badge: m.lang, color: m.langColor, name: m.name.en, native: m.name.native };
    const one = el('div', 'dear-card');
    one.append(mkArt({ ...card, setName: m.setName, localId: m.num.replace(/^#/, '') }, metaSources(m)));
    one.append(el('span', 'dear-name', m.name.en), el('span', 'dear-price', money(amount)));
    box.append(one);
  }
  return box;
}

function totalRow(label, sum, unit) {
  const r = el('div', 'set-total-row');
  const amount = sum.priced || !sum.unpriced ? money(sum.amount) : 'no price';
  r.append(el('span', null, label), el('span', 'set-total-amount', amount));
  if (sum.priced && sum.unpriced) r.append(el('span', 'set-total-gap', noPrice(sum.unpriced, unit)));
  return r;
}

function textRow(label, text) {
  const r = el('div', 'set-total-row');
  r.append(el('span', null, label), el('span', 'set-total-amount', text));
  return r;
}

/** "84 of 207 cards", and its bar. */
function countNodes({ have, total, unit }) {
  const big = el('div', 'panel-big', String(have));
  big.append(el('small', null, ` of ${count(total, unit)}`));
  const track = el('div', 'dash-exp-track'),
    fill = el('div', 'dash-exp-fill');
  fill.style.width = `${(have / total) * 100}%`;
  track.append(fill);
  return { track, big };
}

/** Reads a list's prices and keeps them. `onRead` hears of every start and end, `onStep` of every card. */
function createReader(onRead, onStep) {
  let list = null,
    cardsKey = '',
    size = 0, // how many cards TCGdex is asked for
    loaded = null, // {at, details, failed} once read; {error} when that did not work
    running = null, // AbortController while reading
    done = 0,
    asked = false, // a long list waits for a click
    byCur = new Map(); // currency and kind → Map(card id → pricesByPrint)

  const canPrice = () => state.priceCur !== 'off' && size > 0;

  async function read() {
    running?.abort();
    const mine = (running = new AbortController());
    loaded = null;
    done = 0;
    onRead();
    const ids = list.cards.map(c => c.id);
    const onProgress = n => {
      if (running !== mine) return;
      done = n;
      onStep();
    };
    let res;
    try {
      res = await getSetPriceDetails(ids, { ownSet: list.ownSet, signal: mine.signal, onProgress });
    } catch {
      res = { error: true }; // TCGdex is not answering: the panel says so
    }
    if (running !== mine) return; // another list, or these cards changed
    running = null;
    loaded = { at: Date.now(), ...res };
    byCur = new Map();
    onRead();
  }

  function readIfNeeded() {
    if (!canPrice() || running) return;
    if (loaded && !loaded.error && Date.now() - loaded.at < KEEP_MS) return;
    if (asked || size <= MAX_UNASKED) read();
  }

  return {
    canPrice,
    read,
    readIfNeeded,
    readAsked() {
      asked = true;
      readIfNeeded();
    },
    /** Another list, or the same one with other cards. */
    set(next) {
      const key = next ? next.cards.map(c => c.id).join() : '';
      if (next?.id !== list?.id) asked = false;
      list = next;
      if (key === cardsKey) return;
      cardsKey = key;
      size = next ? lookups(next.cards, { ownSet: next.ownSet }) : 0;
      running?.abort();
      running = null;
      loaded = null;
    },
    /** @returns {Map} card id → its prices by print, in the currency and kind of now */
    prices() {
      const key = `${state.priceCur}:${state.priceKind}`;
      if (!byCur.has(key))
        byCur.set(key, new Map([...loaded.details].map(([id, d]) => [id, pricesByPrint(d, state.priceCur, state.priceKind)])));
      return byCur.get(key);
    },
    get loaded() {
      return loaded;
    },
    get reading() {
      return running ? { done } : null;
    },
  };
}

/** What the price half says now: {text, line?, act?}. Without `act` it is no button. */
function priceSays(list, reader, open) {
  const { loaded, reading } = reader;
  if (reading) return { text: `Prices: ${reading.done} of ${list.cards.length}` };
  if (!loaded) return { text: 'See price', act: reader.readAsked };
  if (loaded.error) return { text: 'No price', line: 'Could not load. Try again', act: reader.read };
  const t = list.totals(reader.prices());
  if (!t.one.priced) return { text: 'No price', line: `None on ${MARKETS[state.priceCur].name}`, act: loaded.failed ? reader.read : null };
  const { amount, unpriced } = t.have;
  // A total that leaves cards out says so.
  return { text: `Worth ${total(amount)}`, line: unpriced && noPrice(unpriced, list.count().unit), act: open };
}

function windowNodes(list, reader) {
  if (!reader.loaded?.details) return [el('p', 'set-total-note', 'Reading prices…')];
  const t = list.totals(reader.prices()),
    dear = dearest(list.missing(), reader.prices());
  const { unit, total: all } = list.count(),
    mine = unit === 'version' && list.ofCards?.(),
    gone = list.missing().length,
    each = list.byPlace ? unit : 'card',
    several = list.cards.some(c => c.keys.length > 1);
  const out = [
    totalRow('Your cards', t.have, unit),
    totalRow(`All ${each}s${several ? ', cheapest version' : ''}`, t.one, each),
    totalRow(`${count(gone, `missing ${each}`)}${several ? ', cheapest version' : ''}`, t.missing, each),
  ];
  if (t.every && all > list.cards.length) out.push(totalRow(`Every version (${all})`, t.every, 'version'));
  // The page counts versions then, so the cards are said here.
  if (mine) out.push(textRow('Cards you have', `${mine.have} of ${mine.total}`));
  if (mine?.partly) out.push(textRow('Cards you have, but not in every version', String(mine.partly)));
  if (dear.length) out.push(el('h3', 'dear-head', 'Most expensive missing cards'), dearCards(list, dear));
  const notes = [priceName(state.priceCur, state.priceKind), languageNote(list.cards[0].id)];
  out.push(el('p', 'set-total-note', notes.filter(Boolean).join(' · ')));
  if (reader.loaded.failed) {
    const p = el('p', 'set-total-note', `${count(reader.loaded.failed, 'card')} could not be loaded. `),
      again = el('button', 'set-back', 'Try again');
    again.type = 'button';
    again.addEventListener('click', reader.read);
    p.append(again);
    out.push(p);
  }
  return out;
}

/**
 * One page's panel: put `el` above the cards, `show` the list, and `sync` when ticks change.
 * @param {() => void} [onPrices] the prices came in, or are in another currency now
 * @param {{on:() => boolean, toggle:() => void}} unnamed only the cards without a version
 */
export function createPricePanel(onPrices, unnamed) {
  let list = null,
    modal = null,
    act = null;
  const box = el('section', 'price-panel'),
    counted = el('div', 'panel-count'),
    bar = el('div', 'panel-bar'),
    priced = el('button', 'panel-price'),
    words = el('span', 'panel-words');
  box.setAttribute('aria-label', 'Your cards and their price');
  box.hidden = true;
  // The one place that says it: a sign on each of those cards would be in the way.
  const line = button('panel-unnamed', '', unnamed.toggle);
  priced.type = 'button';
  priced.append(words);
  counted.append(line);
  box.append(counted, bar, priced);
  const reader = createReader(() => {
    paint();
    if (!reader.reading) onPrices?.();
  }, paintPrice);
  const known = () => (reader.canPrice() && reader.loaded?.details ? reader.prices() : null);
  const priceOf = (id, key, keys) => (known() ? cheapestOf({ id, keys: key ? [key] : keys }, known()) : null);

  function open() {
    modal = showModal({
      title: `Price of ${list.name}`,
      paint: (_q, body) => body.replaceChildren(...windowNodes(list, reader)),
      onClose() {
        modal = null;
      },
    });
  }

  function paintPrice() {
    const on = reader.canPrice();
    priced.hidden = !on;
    box.classList.toggle('only-count', !on);
    if (!on) return;
    const says = priceSays(list, reader, open);
    act = says.act || null;
    priced.classList.toggle('no-act', !act);
    priced.setAttribute('aria-disabled', String(!act));
    words.replaceChildren(el('span', 'panel-big', says.text), ...(says.line ? [el('span', 'panel-line', says.line)] : []));
  }

  function paint() {
    const c = list?.count();
    box.hidden = !c?.total;
    if (box.hidden) return;
    const { track, big } = countNodes(c);
    counted.querySelector('.panel-big')?.remove();
    counted.prepend(big);
    const only = unnamed.on();
    line.hidden = !c.unnamed && !only;
    line.textContent = `${count(c.unnamed, 'card')} without a version`;
    line.title = only ? 'Show every card again' : 'Show only these cards';
    line.setAttribute('aria-pressed', String(only));
    bar.replaceChildren(track);
    paintPrice();
    modal?.repaint();
  }

  priced.addEventListener('click', () => act?.());
  document.addEventListener('tcg:price-cur', () => {
    paint();
    reader.readIfNeeded();
    onPrices?.();
  });

  return {
    el: box,
    /** @param {List|null} next the open list, on every paint of it; null when none is open */
    show(next) {
      list = next;
      reader.set(next);
      paint();
      reader.readIfNeeded();
    },
    /** Ticks changed: the same prices, new sums. */
    sync: paint,
    canPrice: reader.canPrice,
    /** Someone wants the prices: a long list need not wait for a click any more. */
    ask: () => reader.canPrice() && reader.readAsked(),
    /** A version's price, or without `key` that of the cheapest of `keys`; null: not known. */
    priceOf,
    /** The same as words; empty while there is nothing to say. `from`: say so when its versions differ. */
    priceText(id, key, keys, from = false) {
      if (!known()) return '';
      const price = priceOf(id, key, keys);
      if (price === null) return 'no price';
      return from && !key && dearestOf({ id, keys }, known()) > price ? `from ${money(price)}` : money(price);
    },
  };
}
