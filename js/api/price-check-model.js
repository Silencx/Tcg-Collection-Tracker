// =============================================================================
// price-check-model.js — what you see when you press a price in the large card: the other
// prices of that version, and where to look further. Pure.
//
// TCGdex has no price per condition or grade, so nothing is estimated here: the averages mix
// every condition, and the links open the offers in one condition or what graded ones sold for.
// =============================================================================

import { cardPrices, kindFor, rowsForPrint } from './prices-model.js';

// What the market says, never a stand-in: a missing or wrong trend is null here.
const FIGURES = {
  eur: [
    ['now', 'Trend'],
    ['week', '7 days'],
    ['month', '30 days'],
    ['low', 'Cheapest offer'],
  ],
  usd: [
    ['trend', 'Market price'],
    ['mid', 'Middle offer'],
    ['low', 'Cheapest offer'],
  ],
};

// Which of them is on the line already, for each choice.
const ON_LINE = { eur: { trend: 'now', avg: 'month' } };

/**
 * The other prices of one version: not the one that is already on its line. When another
 * figure stands in there, the chosen one is listed without a price.
 * @param {string} kind the price chosen in Settings
 * @param {string} id print key
 * @returns {Array<{label:string, price:number|null}>} empty when there is no price at all
 */
export function priceFigures(detail, currency, kind, id) {
  const shown = kindFor(currency, kind),
    priceOf = k => rowsForPrint(cardPrices(detail, currency, k).rows, id)[0],
    skip = priceOf(shown)?.standIn ? null : ON_LINE[currency]?.[shown] || shown;
  const out = (FIGURES[currency] || []).filter(([k]) => k !== skip).map(([k, label]) => ({ label, price: priceOf(k)?.price ?? null }));
  return out.some(f => f.price !== null) ? out : [];
}

/** Cardmarket's conditions and their numbers, best first. */
export const CONDITIONS = [
  [1, 'Mint'],
  [2, 'Near Mint'],
  [3, 'Excellent'],
  [4, 'Good'],
  [5, 'Light Played'],
  [6, 'Played'],
  [7, 'Poor'],
];
export const NEAR_MINT = 2;

// Cardmarket's numbers for languages; one it has no number for here is not filtered.
const MARKET_LANGS = { EN: 1, FR: 2, DE: 3, ES: 4, IT: 5, SC: 6, JP: 7, PT: 8, KR: 10, TW: 11 };

/**
 * The offers of one product, or null without its number.
 * @param {number|null} product productFor (prices-model.js)
 * @param {{lang?:string, condition?:number}} [o] `lang`: a badge. Only Cardmarket's link has them
 */
export function offersLink(currency, product, { lang, condition = NEAR_MINT } = {}) {
  if (!product) return null;
  if (currency === 'usd') return `https://www.tcgplayer.com/product/${Number(product)}`;
  const q = new URLSearchParams({ idProduct: product, minCondition: condition });
  if (MARKET_LANGS[lang]) q.set('language', MARKET_LANGS[lang]);
  return `https://www.cardmarket.com/en/Pokemon/Products?${q}`;
}

/**
 * What graded ones sold for.
 * @param {string} words the card's name, number and set
 * @param {string} [version] "Holo · Cosmos pattern" → "Cosmos". A normal or holo card isn't
 *   called that by who sells it.
 */
export function gradedLink(words, version = '') {
  const said = version
    .replace(/^(Normal|Holo)( · |$)/, '')
    .replace(/ (stamp|pattern)$/, '')
    .replaceAll(' · ', ' ');
  const q = new URLSearchParams({ _nkw: `${[words, said].filter(Boolean).join(' ')} (PSA,CGC,BGS)`, LH_Sold: '1', LH_Complete: '1' });
  return `https://www.ebay.com/sch/i.html?${q}`;
}
