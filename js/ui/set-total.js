// =============================================================================
// ui/set-total.js — "Set total" in Single set's bottom bar.
//
// TCGdex has no price list per set, so a total reads every card once: about 200 requests
// for a large set. That is why it waits for a click, runs a few at a time, can be stopped,
// and shares its hour of memory with the hover note (api/prices.js). Both markets come in
// the same answers, so ticking a card or switching currency adds up again without asking.
// Nothing is stored.
// =============================================================================

import { state } from '../state.js';
import { MARKETS, formatPrice, priceRefs } from '../api/prices-model.js';
import { KEEP_MS, getSetPriceDetails } from '../api/prices.js';
import { languageNote } from './prices.js';
import { pricesByPrint, setTotals } from './set-total-model.js';
import { el } from './dom.js';

let target = null; // {setKey, cards:[{id, keys}]} — the open set
let loaded = null; // {at, details:Map, failed} once read
let running = null; // AbortController while reading
let open = false;
let byCur = new Map(); // currency → Map(card id → pricesByPrint)

const btn = () => document.getElementById('btn-set-total');
const panel = () => document.getElementById('set-total');

function forget() {
  running?.abort();
  running = null;
  loaded = null;
  open = false;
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
  if (open) paint();
}

const available = () => state.priceCur !== 'off' && !!target?.cards.length && priceRefs(target.cards[0].id, { ownSet: true }).length > 0;

function paint() {
  const b = btn(),
    p = panel();
  if (!b || !p) return;
  const show = available();
  b.hidden = !show;
  b.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!running) {
    b.textContent = open ? 'Hide total' : 'Set total';
    b.title = open ? '' : 'Add up the prices of this set. Reads every card once.';
  }
  p.hidden = !show || !open;
  if (!p.hidden) p.replaceChildren(...totalNodes());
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
  if (!loaded) return [el('p', 'set-total-note', 'Could not load the prices: TCGdex did not answer. Try again later.')];
  const market = MARKETS[state.priceCur];
  const perPrint = state.printView !== 'off';
  const t = setTotals(target.cards, pricesNow(), state.ssChecked, state.ssPrints, { perPrint });
  if (!t.one.priced) return [el('p', 'set-total-note', `No ${market.name} prices for this set.`), ...failedNote()];
  const out = [
    row('Your cards', t.have, perPrint ? 'print' : 'card'),
    row('Cards you still need', t.missing, 'card'),
    row(`One of each card (${target.cards.length})`, t.one, 'card'),
  ];
  const prints = t.every ? t.every.priced + t.every.unpriced : 0;
  if (prints > target.cards.length) out.push(row(`Every print (${prints})`, t.every, 'print'));
  out.push(
    el(
      'p',
      'set-total-note',
      [
        market.name,
        'all listed cards, secret rares included',
        'cheapest print where none is named',
        t.one.unpriced || t.every?.unpriced ? 'cards or prints without a price are left out' : '',
        languageNote(target.cards[0].id),
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    ...failedNote(),
  );
  return out;
}

function failedNote() {
  if (!loaded.failed) return [];
  const p = el('p', 'set-total-note', `${count(loaded.failed, 'card')} could not be loaded. `);
  const again = el('button', 'set-back', 'Try again');
  again.type = 'button';
  again.addEventListener('click', read);
  p.append(again);
  return [p];
}

async function read() {
  if (running) return;
  const mine = (running = new AbortController());
  const ids = target.cards.map(c => c.id);
  const b = btn();
  const progress = n => {
    if (running !== mine) return;
    b.textContent = `Reading ${n} / ${ids.length}`;
    b.title = 'Click to stop';
  };
  progress(0);
  let res = null;
  try {
    res = await getSetPriceDetails(ids, { ownSet: true, onProgress: progress, signal: mine.signal });
  } catch {
    /* TCGdex is not answering: the panel says so */
  }
  if (running !== mine) return; // stopped, or another set is open
  running = null;
  loaded = res && { at: Date.now(), ...res };
  byCur = new Map();
  open = true;
  paint();
}

function onClick() {
  if (running) {
    running.abort();
    running = null;
    paint();
    return;
  }
  if (open) {
    open = false;
    paint();
    return;
  }
  if (loaded && Date.now() - loaded.at < KEEP_MS) {
    open = true;
    paint();
    return;
  }
  read();
}

/** Wire the button once, at boot. */
export function initSetTotal() {
  btn()?.addEventListener('click', onClick);
  document.addEventListener('tcg:price-cur', () => {
    if (state.priceCur === 'off') forget();
    paint();
  });
}
