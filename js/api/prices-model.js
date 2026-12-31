// =============================================================================
// prices-model.js — what a card costs, from TCGdex's card detail. Pure: no DOM, no
// fetch, no state.
//
// TCGdex's REST card detail carries two markets, on the card and again on each entry of
// `variants_detailed` (GraphQL and the list endpoints have neither):
//   pricing.cardmarket  euros, per PRODUCT: trend, avg30 … and the same with "-holo"
//   pricing.tcgplayer   dollars, per product and FINISH: holofoil, reverse-holofoil …
// Neither is converted into the other: they are two markets, often far apart.
//
// Which figure belongs to which print (measured 2026-12-23):
//   · On Cardmarket a normal or holo card and its reverse holo are ONE product: the plain
//     fields are the card, the "-holo" fields its reverse holo. A Poké Ball, Master Ball
//     or cosmos reverse is a product of its own, priced under "-holo", or under the plain
//     fields when "-holo" is empty.
//   · Cardmarket does not split 1st Edition from Unlimited in most sets, so those prints
//     have the same figure and are shown on one line (mergeRows).
//   · 0 means no price, never "free".
//   · Some Cardmarket trends are wrong: exactly 0.02 on a card that sells for far more
//     (Expedition's Charizard, sold for 120 to 399). Measured 2026-12-31 on 3,048 trends of
//     34 sets: 26 were at least 10 times below each of the averages over 1, 7 and 30 days,
//     all of them 0.02. No trend above 0.02 was more than 4.4 times below. So such a trend
//     counts as no price (trendOf). The lowest offer is no judge: one offer of 2,000 on a
//     card of 8 is enough, and it missed 7 of the 26. No trend was too high in that way.
//   · A print TCGdex links to no product has no price. It is never given the card's: a
//     stamped or Jumbo card is worth something else.
// =============================================================================

import { LANGUAGES } from '../config.js';
import { normalizeVariants, readPrint } from './variants.js';
import { printKey, printsOf } from '../ui/prints-model.js';

/** The two markets, by currency. */
export const MARKETS = {
  eur: { field: 'cardmarket', name: 'Cardmarket', unit: 'EUR', sign: '€', label: 'euros' },
  usd: { field: 'tcgplayer', name: 'TCGplayer', unit: 'USD', sign: '$', label: 'dollars' },
};

// The prices each market has: a word for "Cardmarket trend", the button in Settings and what
// it means. TCGplayer has no average over time, so there 'avg' is its market price as well.
const LOWEST = { word: 'lowest', button: 'Lowest', means: 'The cheapest offer. It can be a damaged card.' };
const KINDS = {
  eur: {
    low: LOWEST,
    trend: { word: 'trend', button: 'Trend', means: 'What the card sells for lately.' },
    avg: { word: '30 days', button: '30 days', means: 'The average over the last 30 days.' },
  },
  usd: { low: LOWEST, trend: { word: 'market price', button: 'Market price', means: 'What the card sells for lately.' } },
};
/** The prices to choose from: {low, trend, avg?}. */
export const priceKinds = currency => KINDS[currency] || {};
/** The one shown for the choice `kind`. */
export const kindFor = (currency, kind) => (KINDS[currency]?.[kind] ? kind : 'trend');
/**
 * "Cardmarket trend": whose price it is, and which. With `rows` (cardPrices) it names what
 * those show: "Cardmarket 7 days" when that stood in for the trend.
 */
export function priceName(currency, kind, rows = []) {
  const chosen = KINDS[currency][kindFor(currency, kind)].word;
  const words = new Set(rows.filter(r => r.price !== null).map(r => r.standIn || chosen));
  return `${MARKETS[currency].name} ${[...words].join(' and ') || chosen}`;
}

// ── WHICH CARD TO ASK FOR ─────────────────────────────────────────────────────

// English cards and their translations share ids, and TCGdex gives them all one price.
const WESTERN = new Set(['EN', 'DE', 'FR', 'ES', 'IT', 'PT']);
const API_CODE = new Map(LANGUAGES.map(l => [l.badge, l.apiCode]));

/**
 * Set key → TCGdex set id, for the Japanese sets whose code only one set carries. A code
 * two sets share could price the wrong card, so those sets have none.
 * @param {Array<{key:string, code?:string}>} sets
 */
export function uniqueSetCodes(sets) {
  const owners = new Map();
  for (const s of sets || []) {
    if (!s?.key || !s.code) continue;
    const c = String(s.code).toLowerCase();
    if (!owners.has(c)) owners.set(c, new Map());
    owners.get(c).set(s.key, String(s.code));
  }
  const out = new Map();
  for (const m of owners.values()) if (m.size === 1) for (const [key, code] of m) out.set(key, code);
  return out;
}

/**
 * The TCGdex cards that can price a checklist card, best first: [[apiCode, id], …].
 * Empty when none can, so nothing is requested.
 * @param {string} cardId a checklist id ('EN_sv05-163', 'JP_wild-force_12')
 * @param {{ownSet?:boolean, jpCodes?:Map<string,string>}} [o]
 *   ownSet: the card comes from its own language's set (Sets). Elsewhere a Chinese, Korean,
 *   Thai or Indonesian card can be an old tick on an English card, which is no card there.
 *   Their own sets all start with a capital, and no English one does.
 */
export function priceRefs(cardId, { ownSet = false, jpCodes = null } = {}) {
  const m = /^([A-Z]{2})_(.+)$/.exec(String(cardId));
  if (!m) return [];
  const [, badge, id] = m;
  if (badge === 'JP') {
    const jp = /^(.+)_([^_]+)$/.exec(id);
    const code = jp && jpCodes?.get(jp[1]);
    if (!code) return [];
    return [['ja', `${code}-${/^\d+$/.test(jp[2]) ? jp[2].padStart(3, '0') : jp[2]}`]];
  }
  const api = API_CODE.get(badge);
  if (!api) return [];
  if (badge === 'EN') return [['en', id]];
  // English first: a copied list has cards TCGdex does not serve in that language.
  if (WESTERN.has(badge))
    return [
      ['en', id],
      [api, id],
    ];
  return ownSet || /^[A-Z]/.test(id) ? [[api, id]] : [];
}

// ── WHAT IT COSTS ─────────────────────────────────────────────────────────────

const amount = n => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);

// One TCGdex `pricing` object per market → {product, figures}. `product` only tells two
// prints of one listing apart, and is the number in a link to it; it stays in memory.
const cardmarketOf = p => (p?.cardmarket ? { product: p.cardmarket.idProduct ?? null, f: p.cardmarket } : null);
const USD_FIELDS = { low: 'lowPrice', mid: 'midPrice' };
function tcgplayerOf(p, kind) {
  if (!p?.tcgplayer) return null;
  const f = {};
  let product = null;
  for (const [finish, v] of Object.entries(p.tcgplayer)) {
    if (!v || typeof v !== 'object') continue;
    f[finish] = amount(v[USD_FIELDS[kind] || 'marketPrice']);
    product ??= v.productId ?? null;
  }
  return Object.keys(f).length ? { product, f } : null;
}

// An average stands in for a missing or wrong trend, and the trend for a missing average.
// 7 days before 30: it is the closer one to a trend that is right (1,097 of 1,813 prices, measured
// as above). The lowest offer is another kind of figure: nothing stands in for it.
// 'now', 'week' and 'month' are only for the price check (price-check-model.js): what they say, or nothing.
const EUR_FIELDS = {
  low: ['low'],
  trend: ['trend', 'avg7', 'avg30'],
  avg: ['avg30', 'trend'],
  now: ['trend'],
  week: ['avg7'],
  month: ['avg30'],
};
const STAND_INS = { trend: 'trend', avg7: '7 days', avg30: '30 days' };

// Far above what differs between right figures, so cents on a cheap card never count.
const WRONG_TREND = 10;
/** The trend, or null when every average says it is wrong. `end`: '' or '-holo'. */
function trendOf(f, end) {
  const trend = amount(f['trend' + end]);
  const averages = ['avg1', 'avg7', 'avg30'].map(k => amount(f[k + end])).filter(n => n !== null);
  return trend !== null && averages.length && averages.every(n => n >= trend * WRONG_TREND) ? null : trend;
}

function eurFor(print, src, sharedWithOther, kind) {
  const fields = EUR_FIELDS[kind];
  const first = (end, half) => {
    const prices = fields.map(k => (k === 'trend' ? trendOf(src.f, end) : amount(src.f[k + end])));
    const i = prices.findIndex(n => n !== null);
    if (i >= 0) return [prices[i], half, i ? STAND_INS[fields[i]] : undefined];
    // A wrong trend still says which half is this print's: the other one is not asked.
    return [null, fields.includes('trend') && amount(src.f['trend' + end]) !== null ? half : null];
  };
  const plain = first('', 'plain');
  const holo = first('-holo', 'holo');
  const order = print.type === 'reverse' ? [holo, plain] : [plain, holo];
  // The other half of a shared listing is the other print's price.
  return (sharedWithOther ? order.slice(0, 1) : order).find(([, half]) => half) || [null, null];
}

const FINISHES = { reverse: ['reverse-holofoil'], holo: ['holofoil', 'unlimited-holofoil'], normal: ['normal', 'unlimited'] };
const FIRST_FINISHES = { holo: ['1st-edition-holofoil'], normal: ['1st-edition'] };

function usdFor(print, src, shared) {
  const first = (print.stamp || []).includes('1st-edition');
  const wanted = (first ? FIRST_FINISHES : FINISHES)[print.type] || [];
  const hit = wanted.find(k => src.f[k] != null);
  if (hit) return [src.f[hit], hit];
  // TCGplayer files a Poké Ball reverse as "holofoil": a listing that is this print's
  // alone and has one price can only mean this print.
  const priced = Object.keys(src.f).filter(k => src.f[k] != null);
  return !shared && priced.length === 1 ? [src.f[priced[0]], priced[0]] : [null, null];
}

/**
 * The market's number for a version, for a link to its page. Null when the version has none:
 * the card's would open another card.
 * @param {string|null} [id] print key; null: the card itself
 */
export function productFor(detail, currency, id = null) {
  const read = p => (currency === 'eur' ? cardmarketOf(p) : tcgplayerOf(p))?.product ?? null;
  const base = read(detail?.pricing);
  if (!id || !Array.isArray(detail?.variants_detailed)) return base;
  const known = detail.variants_detailed.find(v => {
    const print = readPrint(v, detail.set?.id);
    return print && printKey(print) === id;
  });
  if (known?.pricing) return read(known.pricing);
  const anyLinked = detail.variants_detailed.some(v => v.pricing);
  return ['normal', 'holo', 'reverse'].includes(id) && !(known && anyLinked) ? base : null;
}

/** Lines with the same figure from the same listing are one line: "Holo / Holo · 1st …". */
function mergeRows(rows) {
  const out = [],
    by = new Map();
  for (const { source, ...r } of rows) {
    const same = source && by.get(source);
    if (same) {
      same.keys.push(...r.keys);
      same.labels.push(r.label);
      continue;
    }
    const line = { keys: r.keys, labels: [r.label], price: r.price, ...(r.standIn && { standIn: r.standIn }) };
    if (source) by.set(source, line);
    out.push(line);
  }
  return out;
}

/**
 * A card's prices on one market, one row per print, in the order the checklist shows them.
 * @param {object|null} detail TCGdex's REST card detail
 * @param {'eur'|'usd'} currency
 * @param {'trend'|'low'|'avg'|'now'|'week'|'month'|'mid'} [kind] the last four for the price check
 * @returns {{rows:Array<{keys:string[], labels:string[], price:number|null, standIn?:string}>, updated:string|null}}
 *   `labels` go with `keys`; more than one when the market has one price for them.
 *   `price` null: that print has no price there. `standIn`: the figure shown is not the chosen
 *   one but this one, such as '7 days'. `updated`: when TCGdex read the market.
 */
export function cardPrices(detail, currency, kind = 'trend') {
  const market = MARKETS[currency];
  if (!detail || !market) return { rows: [], updated: null };
  const read = p => (currency === 'eur' ? cardmarketOf(p) : tcgplayerOf(p, kind));
  const base = read(detail.pricing);

  const prints = new Map();
  for (const v of Array.isArray(detail.variants_detailed) ? detail.variants_detailed : []) {
    const print = readPrint(v, detail.set?.id);
    if (!print) continue;
    const id = printKey(print);
    if (!prints.has(id)) prints.set(id, { print, src: read(v.pricing), linked: !!v.pricing });
  }
  // No print linked to a listing (Sun & Moon, some of Sword & Shield): the card's own
  // price is all there is, and it is the plain prints' price.
  const anyLinked = [...prints.values()].some(p => p.linked);

  const list = printsOf(normalizeVariants(detail));
  if (!list.length) list.push({ key: 'normal', label: 'Card' });
  const entries = list.map(({ key: id, label }) => {
    const known = prints.get(id);
    // A plain print TCGdex describes only by a flag, or that we infer, sits on the card's.
    const plain = id === 'normal' || id === 'holo' || id === 'reverse';
    const src = known?.src || (plain && !(known && anyLinked) ? base : null);
    return { id, label, src, print: known?.print || { type: id } };
  });

  const rows = entries.map(e => {
    if (!e.src) return { keys: [e.id], label: e.label, price: null, source: null };
    const mates = entries.filter(o => o !== e && o.src && o.src.product === e.src.product);
    const [price, field, standIn] =
      currency === 'eur'
        ? eurFor(
            e.print,
            e.src,
            mates.some(o => (o.print.type === 'reverse') !== (e.print.type === 'reverse')),
            EUR_FIELDS[kind] ? kind : 'trend',
          )
        : usdFor(e.print, e.src, mates.length > 0 || e.src === base);
    return { keys: [e.id], label: e.label, price, standIn, source: price === null ? null : `${e.src.product}:${field}` };
  });
  const updated = detail.pricing?.[market.field]?.updated;
  return { rows: mergeRows(rows), updated: typeof updated === 'string' ? updated : null };
}

/**
 * The rows for one print of the card: its own line under its own name, or none when it is
 * not priced. `sharedWith` names the other prints the market has at the same price.
 */
export function rowsForPrint(rows, id) {
  if (!id) return rows;
  return rows
    .filter(r => r.keys.includes(id))
    .map(r => {
      const i = r.keys.indexOf(id);
      return { ...r, keys: [id], labels: [r.labels[i]], sharedWith: r.labels.filter((_, j) => j !== i) };
    });
}

/** "€303.58", written the reader's way. */
export function formatPrice(n, currency, locale) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: MARKETS[currency].unit }).format(n);
}

/** The same for a total that is read at a glance: "€4,143", and with cents below 100. */
export function formatTotal(n, currency, locale) {
  if (n < 100) return formatPrice(n, currency, locale);
  return new Intl.NumberFormat(locale, { style: 'currency', currency: MARKETS[currency].unit, maximumFractionDigits: 0 }).format(n);
}
