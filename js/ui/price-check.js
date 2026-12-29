// =============================================================================
// ui/price-check.js — a price in the large card is a button: under it come the other prices of
// that version and two links. For every card, also one you don't have. Nothing is stored.
// The rules are in api/price-check-model.js.
// =============================================================================

import { CONDITIONS, NEAR_MINT, gradedLink, offersLink, priceFigures } from '../api/price-check-model.js';
import { MARKETS, formatPrice, productFor } from '../api/prices-model.js';
import { state } from '../state.js';
import { button, el } from './dom.js';
import { showRowPrice } from './prints-ui.js';

let condition = NEAR_MINT; // for the next card too, until the app closes
let open = null; // {btn, panel}: one at a time

function mkLink(text) {
  const a = el('a', 'price-link', text);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function mkOffers(product, lang) {
  const a = mkLink(`Offers on ${MARKETS[state.priceCur].name} ›`),
    line = el('div', 'price-check-line');
  const show = () => {
    a.href = offersLink(state.priceCur, product, { lang, condition });
  };
  show();
  if (state.priceCur !== 'eur') line.append(el('span', '', 'Not graded'));
  else {
    const pick = el('select');
    pick.setAttribute('aria-label', 'At least in this condition');
    for (const [value, name] of CONDITIONS) pick.append(new Option(name, value, false, value === condition));
    pick.addEventListener('change', () => {
      condition = Number(pick.value);
      show();
    });
    line.append(pick);
  }
  line.append(a);
  return line;
}

function mkPanel(figures, { detail, key, label, cardId, words }) {
  const panel = el('div', 'price-check'),
    list = el('dl', 'price-figures');
  for (const f of figures) {
    const one = el('div');
    one.append(el('dt', '', f.label), el('dd', '', f.price === null ? '~' : formatPrice(f.price, state.priceCur)));
    list.append(one);
  }
  panel.append(list);
  const product = productFor(detail, state.priceCur, key);
  if (product) panel.append(mkOffers(product, cardId.split('_')[0]));
  const sold = mkLink('Sold on eBay ›'),
    graded = el('div', 'price-check-line');
  sold.href = gradedLink(words, label.split(' / ')[0]);
  graded.append(el('span', '', 'Graded'), sold);
  panel.append(graded);
  return panel;
}

function close() {
  open?.panel.remove();
  open?.btn.setAttribute('aria-expanded', 'false');
  open = null;
}

/**
 * The price of one version as a button, or null when there is nothing more to say about it.
 * @param {string} text the price, or 'no price'
 * @param {{detail:object, key:string, label:string, cardId:string, words:string}} about
 *   `words`: the card's name, number and set, to search with
 * @param {(panel:Element) => void} place puts the opened part in the page
 */
export function mkPriceButton(text, about, place) {
  const figures = priceFigures(about.detail, state.priceCur, state.priceKind, about.key);
  if (!figures.length) return null;
  const btn = button('price-btn', '', () => {
    const was = open?.btn === btn;
    close();
    if (was) return;
    open = { btn, panel: mkPanel(figures, about) };
    btn.setAttribute('aria-expanded', 'true');
    place(open.panel);
    open.panel.scrollIntoView({ block: 'nearest' });
  });
  showRowPrice(btn, text);
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', `${text}, ${about.label}: more prices`);
  return btn;
}
