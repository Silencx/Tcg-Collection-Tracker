// =============================================================================
// ui/set-total.js — "Price of this set" in an open set's More menu, and its window.
//
// TCGdex has no price list per set, so a total reads every card once: about 200 requests
// for a large set. That is why it waits for a click, runs a few at a time, stops when the
// window closes, and shares its hour of memory with the hover note (api/prices.js). Both markets come in
// the same answers, so ticking a card or switching currency adds up again without asking.
// Nothing is stored.
// =============================================================================

import { state } from '../state.js';
import { MARKETS, formatPrice, priceRefs } from '../api/prices-model.js';
import { KEEP_MS, getSetPriceDetails } from '../api/prices.js';
import { languageNote } from './prices.js';
import { pricesByPrint, setTotals } from './set-total-model.js';
import { el } from './dom.js';
import { showModal } from './pickers.js';

let target = null; // {setKey, name, cards:[{id, keys}]} — the open set
let loaded = null; // {at, details:Map, failed} once read
let running = null; // AbortController while reading
let reading = 0; // cards read so far
let modal = null; // the window, while it is open
let byCur = new Map(); // currency → Map(card id → pricesByPrint)

const btn = () => document.getElementById('btn-set-total');

function stop() {
  running?.abort();
  running = null;
}

function forget() {
  stop();
  loaded = null;
  byCur = new Map();
}

/** The open set, on every paint of it; null when none is open. */
export function setTotalTarget(next) {
  if (next?.setKey !== target?.setKey) forget();
  target = next;
  paint();
}

/** Ticks changed: same prices, new sums. */
export function syncSetTotal() {
  modal?.repaint();
}

const available = () => state.priceCur !== 'off' && !!target?.cards.length && priceRefs(target.cards[0].id, { ownSet: true }).length > 0;

function paint() {
  const b = btn();
  if (b) b.hidden = !available();
  modal?.repaint();
}

function pricesNow() {
  const cur = state.priceCur;
  if (!byCur.has(cur)) {
    byCur.set(cur, new Map([...loaded.details].map(([id, d]) => [id, pricesByPrint(d, cur)])));
  }
  return byCur.get(cur);
}

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

function row(label, total, unit) {
  const r = el('div', 'set-total-row');
  const amount = total.priced || !total.unpriced ? formatPrice(total.amount, state.priceCur) : 'no price';
  r.append(el('span', null, label), el('span', 'set-total-amount', amount));
  if (total.priced && total.unpriced) r.append(el('span', 'set-total-gap', `without ${count(total.unpriced, unit)}`));
  return r;
}

function totalNodes() {
  if (!loaded) return [retry('The prices could not be loaded. ')];
  const market = MARKETS[state.priceCur];
  const perPrint = state.printView !== 'off';
  const t = setTotals(target.cards, pricesNow(), state.ssChecked, state.ssPrints, { perPrint });
  if (!t.one.priced) return [el('p', 'set-total-note', `No ${market.name} prices for this set.`), ...failedNote()];
  const out = [
    row('Your cards', t.have, perPrint ? 'version' : 'card'),
    row('Missing cards', t.missing, 'card'),
    row(`One of each card (${target.cards.length})`, t.one, 'card'),
  ];
  const prints = t.every ? t.every.priced + t.every.unpriced : 0;
  if (prints > target.cards.length) out.push(row(`Every version (${prints})`, t.every, 'version'));
  out.push(
    el(
      'p',
      'set-total-note',
      [`Prices from ${market.name}`, 'the cheapest version where none is named', languageNote(target.cards[0].id)]
        .filter(Boolean)
        .join(' · '),
    ),
    ...failedNote(),
  );
  return out;
}

function failedNote() {
  return loaded.failed ? [retry(`${count(loaded.failed, 'card')} could not be loaded. `)] : [];
}

function retry(text) {
  const p = el('p', 'set-total-note', text);
  const again = el('button', 'set-back', 'Try again');
  again.type = 'button';
  again.addEventListener('click', read);
  p.append(again);
  return p;
}

async function read() {
  if (running) return;
  const mine = (running = new AbortController());
  const onProgress = n => {
    if (running !== mine) return;
    reading = n;
    modal?.repaint();
  };
  onProgress(0);
  let res = null;
  try {
    res = await getSetPriceDetails(
      target.cards.map(c => c.id),
      { ownSet: true, onProgress, signal: mine.signal },
    );
  } catch {
    /* TCGdex is not answering: the window says so */
  }
  if (running !== mine) return; // closed, or another set is open
  running = null;
  loaded = res && { at: Date.now(), ...res };
  byCur = new Map();
  modal?.repaint();
}

function open() {
  if (!available()) return;
  if (!loaded || Date.now() - loaded.at >= KEEP_MS) read();
  modal = showModal({
    title: `Price of ${target.name}`,
    paint(_q, list) {
      const nodes = running ? [el('p', 'set-total-note', `Reading prices: ${reading} of ${target.cards.length} cards…`)] : totalNodes();
      list.replaceChildren(...nodes);
    },
    onClose() {
      modal = null;
      stop();
    },
  });
  modal.list.setAttribute('role', 'status');
}

/** Wire the button once, at boot. */
export function initSetTotal() {
  btn()?.addEventListener('click', open);
  document.addEventListener('tcg:price-cur', () => {
    if (state.priceCur === 'off') forget();
    paint();
  });
}
