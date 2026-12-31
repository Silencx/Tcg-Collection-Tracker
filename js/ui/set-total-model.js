// =============================================================================
// ui/set-total-model.js — what a set, a master set or a binder adds up to, DOM-free.
//
// Same split as setmode-model.js: the sums here, the panel in price-panel.js. The price of
// each print is prices-model.js's; nothing is estimated. A card or print without a price
// adds nothing and is counted, so the panel can say how much the total leaves out.
// =============================================================================

import { cardPrices, priceRefs } from '../api/prices-model.js';
import { printId, tracksPrints } from './prints-model.js';

/** One card's prices by print key. Two prints on one line cost the same each. */
export function pricesByPrint(detail, currency, kind) {
  const out = new Map();
  for (const r of cardPrices(detail, currency, kind).rows) {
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

// Only prints the checklist has: a card without a print list is any print of it.
function pricesOf({ id, keys }, prices) {
  const by = prices.get(id) || new Map();
  return keys.length ? keys.filter(k => by.has(k)).map(k => by.get(k)) : [...by.values()];
}
/** What a card costs, or null: the cheapest of the versions it stands for. */
export function cheapestOf(card, prices) {
  const found = pricesOf(card, prices);
  return found.length ? Math.min(...found) : null;
}

/** The same for the most expensive of them. */
export function dearestOf(card, prices) {
  const found = pricesOf(card, prices);
  return found.length ? Math.max(...found) : null;
}

/** How many cards TCGdex is asked for. A card and its translations are one there. */
export function lookups(cards, { ownSet = false } = {}) {
  const asked = new Set();
  for (const { id } of cards) {
    // Which code a Japanese set has there is not known here: it counts by itself.
    const ref = id.startsWith('JP_') ? [id] : priceRefs(id, { ownSet })[0];
    if (ref) asked.add(ref.join('/'));
  }
  return asked.size;
}

/** The `most` missing cards that cost most, each at its cheapest: [{id, amount}]. */
export function dearest(missing, prices, most = 3) {
  return missing
    .map(card => ({ id: card.id, amount: cheapestOf(card, prices) }))
    .filter(c => c.amount !== null)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, most);
}

/**
 * A binder, where each chosen version is a place of its own.
 * @param {Array<{id:string, keys:string[], owned:boolean, unnamed?:boolean, named?:string[]}>} places
 *   `keys`: the version, or none; `named`: where the card is one place, the versions of it you have;
 *   `unnamed`: you have the card without a version. As in setTotals it is worth its cheapest, once.
 * @returns the same as setTotals; `every` is null
 */
export function placeTotals(places, prices) {
  const have = sum(),
    missing = sum(),
    one = sum(),
    unnamed = new Map();
  for (const p of places) {
    const price = cheapestOf(p, prices);
    add(one, price);
    if (p.owned && p.named?.length) for (const key of p.named) add(have, cheapestOf({ id: p.id, keys: [key] }, prices));
    else add(p.owned ? have : missing, price);
    if (p.unnamed) unnamed.set(p.id, [...(unnamed.get(p.id) || []), ...p.keys]);
  }
  for (const [id, keys] of unnamed) add(have, cheapestOf({ id, keys }, prices));
  return { have, missing, one, every: null };
}

/**
 * @param {Array<{id:string, keys:string[]}>} cards the set: checklist ids and print keys
 * @param {Map<string, Map<string, number>>} prices card id → pricesByPrint
 * @param {Set<string>} owned ticked cards
 * @param {Set<string>} ownedPrints ticked prints
 * @param {{perPrint?:boolean}} [o] versions are counted: then there is a price for every one
 * @returns {{have, missing, one, every}} each {amount, priced, unpriced}:
 *   have     what is ticked: the prints named, in every view; a card with none named as its cheapest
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
    const cheapest = cheapestOf({ id, keys }, prices);
    const tracked = tracksPrints(keys);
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
