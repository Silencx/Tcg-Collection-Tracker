// Which price belongs to which print, and which TCGdex card is asked. The shapes are
// TCGdex's REST card detail as read on 2026-12-23; figures and listing ids are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  cardPrices,
  formatPrice,
  kindFor,
  priceKinds,
  priceName,
  priceRefs,
  rowsForPrint,
  uniqueSetCodes,
} from '../js/api/prices-model.js';

const cm = (idProduct, trend, holo, more = {}) => ({
  updated: '2026-12-23T10:00:00.000Z',
  unit: 'EUR',
  idProduct,
  trend,
  'trend-holo': holo,
  ...more,
});
const tp = (productId, finishes) => ({
  updated: '2026-12-23T11:00:00.000Z',
  unit: 'USD',
  ...Object.fromEntries(Object.entries(finishes).map(([k, marketPrice]) => [k, { productId, marketPrice }])),
});
const flags = o => ({ normal: false, reverse: false, holo: false, firstEdition: false, wPromo: false, ...o });
const card = (setId, variants, pricing, detailed) => ({
  id: `${setId}-1`,
  localId: '1',
  set: { id: setId },
  variants: flags(variants),
  pricing,
  variants_detailed: detailed,
});
const table = (d, cur) => Object.fromEntries(cardPrices(d, cur).rows.map(r => [r.keys.join('+'), r.price]));

const shared = { cardmarket: cm(1, 0.02, 0.11), tcgplayer: tp(9, { normal: 0.1, 'reverse-holofoil': 0.14 }) };
const eevee = card('sv08.5', { normal: true, reverse: true }, shared, [
  { type: 'normal', size: 'standard', pricing: shared },
  { type: 'reverse', size: 'standard', pricing: shared },
  { type: 'reverse', foil: 'pokeball', pricing: { cardmarket: cm(2, 0.25, 0.39), tcgplayer: tp(10, { holofoil: 0.4 }) } },
  { type: 'reverse', foil: 'masterball', pricing: { cardmarket: cm(3, 0, 1.76), tcgplayer: tp(11, { holofoil: 1.11 }) } },
  { type: 'reverse', foil: 'cosmos', pricing: { cardmarket: cm(4, 2.79, 0), tcgplayer: null } },
  { type: 'normal', stamp: ['pokemon-center'] },
]);

test('each print gets its own price on both markets', () => {
  assert.deepEqual(table(eevee, 'eur'), {
    normal: 0.02,
    reverse: 0.11,
    'reverse.pokeball': 0.39,
    'reverse.masterball': 1.76,
    'reverse.cosmos': 2.79,
    'normal.pokemon-center': null,
  });
  assert.deepEqual(table(eevee, 'usd'), {
    normal: 0.1,
    reverse: 0.14,
    'reverse.pokeball': 0.4,
    'reverse.masterball': 1.11,
    'reverse.cosmos': null,
    'normal.pokemon-center': null,
  });
  assert.equal(cardPrices(eevee, 'usd').updated, '2026-12-23T11:00:00.000Z');
});

test('a print never borrows the other print of its listing', () => {
  const p = { cardmarket: cm(1, 5, 0), tcgplayer: tp(9, { normal: 4 }) };
  const d = card('sv01', { normal: true, reverse: true }, p, [
    { type: 'normal', pricing: p },
    { type: 'reverse', pricing: p },
  ]);
  assert.deepEqual(table(d, 'eur'), { normal: 5, reverse: null });
  assert.deepEqual(table(d, 'usd'), { normal: 4, reverse: null });
});

test('1st Edition: apart on TCGplayer, one line on Cardmarket, which does not split it', () => {
  const p = { cardmarket: cm(1, 32.97, 11.37), tcgplayer: tp(9, { '1st-edition-holofoil': 111.81, 'unlimited-holofoil': 45.75 }) };
  const d = card('neo1', { holo: true, firstEdition: true }, p, [
    { type: 'holo', pricing: p },
    { type: 'holo', stamp: ['1st-edition'], pricing: p },
  ]);
  assert.deepEqual(table(d, 'usd'), { holo: 45.75, 'holo.1st-edition': 111.81 });
  const { rows } = cardPrices(d, 'eur');
  assert.deepEqual(rows, [{ keys: ['holo', 'holo.1st-edition'], labels: ['Holo', 'Holo · 1st Edition stamp'], price: 32.97 }]);
  // A tile that is one print shows that print alone, and says who shares the price.
  assert.deepEqual(rowsForPrint(rows, 'holo.1st-edition'), [
    { keys: ['holo.1st-edition'], labels: ['Holo · 1st Edition stamp'], price: 32.97, sharedWith: ['Holo'] },
  ]);
  assert.deepEqual(rowsForPrint(rows, null), rows);
  assert.deepEqual(rowsForPrint(rows, 'reverse'), []);
});

test("a card with no print linked to a listing uses the card's own price, for plain prints", () => {
  const p = { cardmarket: cm(1, 0.15, 0.37), tcgplayer: tp(9, { normal: 0.16, 'reverse-holofoil': 0.42 }) };
  const d = { ...card('sm1', { normal: true }, p, [{ type: 'normal', size: 'standard' }]), rarity: 'Common', name: 'Caterpie' };
  // The reverse is one the checklist infers for the era; both markets price it.
  assert.deepEqual(table(d, 'eur'), { normal: 0.15, reverse: 0.37 });
  assert.deepEqual(table(d, 'usd'), { normal: 0.16, reverse: 0.42 });
});

test('an unlinked print beside linked ones has no price', () => {
  const p = { cardmarket: cm(1, 17.45, 49.3), tcgplayer: tp(9, { holofoil: 140, 'reverse-holofoil': 185 }) };
  const d = card('ex9', { normal: true, holo: true }, p, [
    { type: 'holo', pricing: p },
    { type: 'reverse', stamp: ['set-logo'], pricing: p },
    { type: 'normal' },
  ]);
  // The EX era's set-logo reverse is the checklist's plain reverse (variants.js).
  assert.deepEqual(table(d, 'eur'), { normal: null, holo: 17.45, reverse: 49.3 });
  assert.deepEqual(table(d, 'usd'), { normal: null, holo: 140, reverse: 185 });
});

test('the 30-day average stands in for a missing trend; no pricing, no price', () => {
  const p = { cardmarket: cm(1, 0, null, { avg30: 12.5 }) };
  assert.deepEqual(table(card('sv01', { holo: true }, p, [{ type: 'holo', pricing: p }]), 'eur'), { holo: 12.5 });
  assert.deepEqual(table(card('A1', { normal: true }, { cardmarket: null, tcgplayer: null }, [{ type: 'normal' }]), 'eur'), {
    normal: null,
  });
  assert.deepEqual(cardPrices(null, 'eur'), { rows: [], updated: null });
  assert.deepEqual(table({ pricing: { cardmarket: cm(1, 3, 0) } }, 'eur'), { normal: 3 });
});

test('which TCGdex card prices a tile', () => {
  assert.deepEqual(priceRefs('EN_sv05-163'), [['en', 'sv05-163']]);
  assert.deepEqual(priceRefs('IT_base3-1'), [
    ['en', 'base3-1'],
    ['it', 'base3-1'],
  ]);
  // A Chinese tile on an English card is no real card; one from its own set is.
  assert.deepEqual(priceRefs('TW_sv05-163'), []);
  assert.deepEqual(priceRefs('TW_SV7a-052', { ownSet: true }), [['zh-tw', 'SV7a-052']]);
  assert.deepEqual(priceRefs('nonsense'), []);
});

test('Japanese cards go by their set code, unless two sets share it', () => {
  const jpCodes = uniqueSetCodes([
    { key: 'wild-force', code: 'SV5K' },
    { key: 'one', code: 'P' },
    { key: 'two', code: 'p' },
    { key: 'none', code: null },
  ]);
  assert.deepEqual([...jpCodes], [['wild-force', 'SV5K']]);
  assert.deepEqual(priceRefs('JP_wild-force_12', { jpCodes }), [['ja', 'SV5K-012']]);
  assert.deepEqual(priceRefs('JP_wild-force_12a', { jpCodes }), [['ja', 'SV5K-12a']]);
  assert.deepEqual(priceRefs('JP_one_1', { jpCodes }), []);
  assert.deepEqual(priceRefs('JP_wild-force_12'), []);
});

test('prices are written with their currency', () => {
  assert.equal(formatPrice(1019.67, 'usd', 'en-US'), '$1,019.67');
  assert.equal(formatPrice(0.5, 'eur', 'en-US'), '€0.50');
});

test('the lowest offer, the trend or the 30-day average', () => {
  const eur = { ...cm(1, 10, 20), low: 3, 'low-holo': 4, avg30: 11, 'avg30-holo': 22 },
    usd = {
      unit: 'USD',
      normal: { productId: 9, lowPrice: 2, marketPrice: 8 },
      'reverse-holofoil': { productId: 9, lowPrice: 5, marketPrice: 9 },
    };
  const d = card('sv01', { normal: true, reverse: true }, { cardmarket: eur, tcgplayer: usd });
  const both = (cur, kind) => cardPrices(d, cur, kind).rows.map(r => r.price);
  assert.deepEqual(both('eur', 'low'), [3, 4]);
  assert.deepEqual(both('eur', 'trend'), [10, 20]);
  assert.deepEqual(both('eur'), [10, 20]);
  assert.deepEqual(both('eur', 'avg'), [11, 22]);
  assert.deepEqual(both('usd', 'low'), [2, 5]);
  assert.deepEqual(both('usd', 'trend'), [8, 9]);
  // TCGplayer has no average: its market price is shown, and named so.
  assert.deepEqual(both('usd', 'avg'), [8, 9]);
  assert.equal(kindFor('usd', 'avg'), 'trend');
});

test('trend and average stand in for each other, never for the lowest offer', () => {
  const one = (more, kind) => cardPrices(card('sv01', { normal: true }, { cardmarket: cm(1, 0, 0, more) }), 'eur', kind).rows[0].price;
  assert.equal(one({ avg30: 7 }, 'trend'), 7);
  assert.equal(one({ trend: 6 }, 'avg'), 6);
  assert.equal(one({ trend: 6, avg30: 7 }, 'low'), null);
});

// TCGdex's figures of 2026-12-31 for Expedition's Charizard, a holo and its reverse.
const charizard = {
  ...cm(274881, 0.02, 244.36),
  ...{ avg: 208.56, low: 27, avg1: 120, avg7: 205.53, avg30: 398.72 },
  ...{ 'avg-holo': 90.5, 'low-holo': 27, 'avg1-holo': 120, 'avg7-holo': 108.36, 'avg30-holo': 228.06 },
};
const both = figures => card('ecard1', { holo: true, reverse: true }, { cardmarket: figures });
const shown = (figures, kind) => cardPrices(both(figures), 'eur', kind).rows.map(r => [r.price, r.standIn]);

test('a trend far below every average is wrong: the 7 days stand in, and say so', () => {
  assert.deepEqual(shown(charizard, 'trend'), [
    [205.53, '7 days'],
    [244.36, undefined],
  ]);
  assert.deepEqual(shown(charizard, 'low'), [
    [27, undefined],
    [27, undefined],
  ]);
  assert.deepEqual(shown(charizard, 'avg'), [
    [398.72, undefined],
    [228.06, undefined],
  ]);
  // It does not come in as the stand-in of a missing average either.
  assert.deepEqual(shown({ ...charizard, avg30: 0 }, 'avg')[0], [null, undefined]);
  const { rows } = cardPrices(both(charizard), 'eur');
  assert.equal(priceName('eur', 'trend', rows), 'Cardmarket 7 days and trend');
  assert.equal(priceName('eur', 'trend', rowsForPrint(rows, 'holo')), 'Cardmarket 7 days');
  assert.equal(priceName('eur', 'trend', rowsForPrint(rows, 'reverse')), 'Cardmarket trend');
});

test('the holo figures are judged by their own averages', () => {
  const swapped = { ...charizard, trend: 199, 'trend-holo': 0.02 };
  assert.deepEqual(shown(swapped, 'trend'), [
    [199, undefined],
    [108.36, '7 days'],
  ]);
});

test('a right trend stays: cents on a cheap card, a falling price, one dear offer', () => {
  const plain = more => shown({ ...cm(1, 0, 0), ...more }, 'trend')[0];
  // Base Set Onix, 151 Slowpoke and Hakuryu, and Tentacool from Legend Maker: real cheap cards.
  assert.deepEqual(plain({ trend: 0.02, avg1: 0.02, avg7: 0.1, avg30: 0.1 }), [0.02, undefined]);
  assert.deepEqual(plain({ trend: 0.02, avg1: 0.04, avg7: 0.1, avg30: 0.6, low: 0.02 }), [0.02, undefined]);
  assert.deepEqual(plain({ trend: 0.02, avg1: 0.12, avg7: 0.16, avg30: 0.3, low: 0.02 }), [0.02, undefined]);
  assert.deepEqual(plain({ trend: 31.84, avg1: 160, avg7: 105.7, avg30: 255.99, low: 7 }), [31.84, undefined]);
  assert.deepEqual(plain({ trend: 49.66, avg1: 16, avg7: 46.07, avg30: 46.04, low: 2400 }), [49.66, undefined]);
});

test("nothing to trust is no price, and not the other half's", () => {
  const p = { cardmarket: { ...cm(1, 0.02, 123), avg1: 50, avg7: 0, avg30: null, low: 27 } };
  const d = card('base1', { holo: true }, p, [{ type: 'holo', pricing: p }]);
  assert.deepEqual(table(d, 'eur'), { holo: null });
});

test('a price is named by its market and kind', () => {
  assert.equal(priceName('eur', 'trend'), 'Cardmarket trend');
  assert.equal(priceName('eur', 'avg'), 'Cardmarket 30 days');
  assert.equal(priceName('usd', 'avg'), 'TCGplayer market price');
  assert.deepEqual(Object.keys(priceKinds('usd')), ['low', 'trend']);
  assert.deepEqual(priceKinds('off'), {});
});
