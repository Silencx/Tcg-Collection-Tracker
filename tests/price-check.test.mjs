// What the price check says of a version, and where its links go. Figures are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradedLink, offersLink, priceFigures } from '../js/api/price-check-model.js';
import { productFor } from '../js/api/prices-model.js';

const cm = { idProduct: 1, trend: 5, low: 1, avg7: 6, avg30: 7, 'trend-holo': 50, 'low-holo': 10, 'avg7-holo': 60, 'avg30-holo': 0 };
const tp = { normal: { productId: 9, marketPrice: 4, midPrice: 5, lowPrice: 2 } };
const pricing = { cardmarket: cm, tcgplayer: tp };
const detail = {
  set: { id: 'sv03.5' },
  variants: { normal: true, reverse: true },
  pricing,
  variants_detailed: [
    { type: 'normal', pricing },
    { type: 'reverse', pricing },
    { type: 'reverse', foil: 'pokeball', pricing: { cardmarket: { idProduct: 2, 'trend-holo': 1 } } },
    { type: 'normal', size: 'jumbo' },
  ],
};
const figures = (...a) => Object.fromEntries(priceFigures(detail, ...a).map(f => [f.label, f.price]));

test('the check shows the prices that are not on the line yet', () => {
  assert.deepEqual(figures('eur', 'trend', 'normal'), { '7 days': 6, '30 days': 7, 'Cheapest offer': 1 });
  assert.deepEqual(figures('eur', 'avg', 'normal'), { Trend: 5, '7 days': 6, 'Cheapest offer': 1 });
  assert.deepEqual(figures('eur', 'low', 'normal'), { Trend: 5, '7 days': 6, '30 days': 7 });
  assert.deepEqual(figures('usd', 'trend', 'normal'), { 'Middle offer': 5, 'Cheapest offer': 2 });
  assert.deepEqual(figures('usd', 'avg', 'normal'), { 'Middle offer': 5, 'Cheapest offer': 2 });
});

test('a reverse holo has its own figures, and the trend is not passed off as an average', () => {
  assert.deepEqual(figures('eur', 'trend', 'reverse'), { '7 days': 60, '30 days': null, 'Cheapest offer': 10 });
});

test('a wrong trend is not shown as one, whatever is chosen', () => {
  // Water Energy from Base Set, as TCGdex had it on 2026-12-31.
  const wrong = { idProduct: 1, trend: 0.02, low: 0.02, avg1: 0.31, avg7: 0.25, avg30: 0.41, 'trend-holo': 1.66 };
  const d = { set: { id: 'base1' }, variants: { normal: true }, pricing: { cardmarket: wrong } };
  const of = kind => Object.fromEntries(priceFigures(d, 'eur', kind, 'normal').map(f => [f.label, f.price]));
  assert.deepEqual(of('trend'), { Trend: null, '7 days': 0.25, '30 days': 0.41, 'Cheapest offer': 0.02 });
  assert.deepEqual(of('avg'), { Trend: null, '7 days': 0.25, 'Cheapest offer': 0.02 });
  assert.deepEqual(of('low'), { Trend: null, '7 days': 0.25, '30 days': 0.41 });
});

test('without any price there is nothing to open', () => {
  assert.deepEqual(priceFigures(detail, 'eur', 'trend', 'normal.jumbo'), []);
  assert.deepEqual(priceFigures(null, 'eur', 'trend', 'normal'), []);
  assert.deepEqual(priceFigures(detail, 'off', 'trend', 'normal'), []);
});

test('a version is linked to its own product, and to none rather than to another card', () => {
  assert.equal(productFor(detail, 'eur', 'normal'), 1);
  assert.equal(productFor(detail, 'eur', 'reverse.pokeball'), 2);
  assert.equal(productFor(detail, 'eur', 'normal.jumbo'), null);
  assert.equal(offersLink('eur', null), null);
});

test('the links ask for the condition and language, and escape the name', () => {
  const asked = (...a) => Object.fromEntries(new URL(offersLink(...a)).searchParams);
  assert.deepEqual(asked('eur', 5, { lang: 'JP' }), { idProduct: '5', minCondition: '2', language: '7' });
  assert.deepEqual(asked('eur', 5, { lang: 'TH', condition: 5 }), { idProduct: '5', minCondition: '5' });
  assert.equal(offersLink('usd', 9, { lang: 'EN' }), 'https://www.tcgplayer.com/product/9');
  const words = version => new URL(gradedLink('Mew & co 151', version)).searchParams.get('_nkw');
  assert.equal(words(''), 'Mew & co 151 (PSA,CGC,BGS)');
  assert.equal(words('Holo'), 'Mew & co 151 (PSA,CGC,BGS)');
  assert.equal(words('Normal · Gamestop stamp'), 'Mew & co 151 Gamestop (PSA,CGC,BGS)');
  assert.equal(words('Reverse holo · Cosmos pattern'), 'Mew & co 151 Reverse holo Cosmos (PSA,CGC,BGS)');
});
