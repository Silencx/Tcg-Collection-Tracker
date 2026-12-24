// =============================================================================
// ui/set-total-model.js — what a set adds up to, DOM-free.
//
// Same split as setmode-model.js: the sums here, the panel in set-total.js. The price of
// each print is prices-model.js's; nothing is estimated. A card or print without a price
// adds nothing and is counted, so the panel can say how much the total leaves out.
// =============================================================================

import { cardPrices } from '../api/prices-model.js';
import { printId, tracksPrints } from './prints-model.js';

/** One card's prices by print key. Two prints on one line cost the same each. */
export function pricesByPrint(detail, currency) {
  const out = new Map();
  for (const r of cardPrices(detail, currency).rows) {
    if (r.price !== null) for (const k of r.keys) out.set(k, r.price);
  }
  return out;
}

const sum = () => ({ amount: 0, priced: 0, unpriced: 0 });
function add(s, price) {
  if (price == null) {
    s.unpriced++;
    return;
  }
  s.amount += price;
  s.priced++;
}

/**
 * @param {Array<{id:string, keys:string[]}>} cards the set: checklist ids and print keys
 * @param {Map<string, Map<string, number>>} prices card id → pricesByPrint
 * @param {Set<string>} owned ticked cards
 * @param {Set<string>} ownedPrints ticked prints
 * @param {{perPrint?:boolean}} [o] prints are tracked: ticked prints count one by one
 * @returns {{have, missing, one, every}} each {amount, priced, unpriced}:
 *   have     what is ticked; a card with no print named counts as its cheapest
 *   missing  the cheapest print of each card not ticked
 *   one      the cheapest print of every card
 *   every    every print of every card, or null when prints are not tracked
 */
export function setTotals(cards, prices, owned, ownedPrints, { perPrint = false } = {}) {
  const have = sum(),
    missing = sum(),
    one = sum(),
    every = perPrint ? sum() : null;
  for (const { id, keys } of cards) {
    const by = prices.get(id) || new Map();
    // Only prints the checklist has: a card without a print list is any print of it.
    const found = keys.length ? keys.filter(k => by.has(k)).map(k => by.get(k)) : [...by.values()];
    const cheapest = found.length ? Math.min(...found) : null;
    const tracked = perPrint && tracksPrints(keys);
    add(one, cheapest);
    if (every) {
      if (tracked) keys.forEach(k => add(every, by.get(k)));
      else add(every, cheapest);
    }
    if (!owned.has(id)) {
      add(missing, cheapest);
      continue;
    }
    const named = tracked ? keys.filter(k => ownedPrints.has(printId(id, k))) : [];
    if (named.length) named.forEach(k => add(have, by.get(k)));
    else add(have, cheapest);
  }
  return { have, missing, one, every };
}
