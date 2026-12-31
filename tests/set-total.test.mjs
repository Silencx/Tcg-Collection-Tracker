// Set totals: the sums, and how a set's prices are read. Figures are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { formatTotal } from '../js/api/prices-model.js';
import { cheapestOf, dearest, dearestOf, lookups, placeTotals, pricesByPrint, setTotals } from '../js/ui/set-total-model.js';
import { getSetPriceDetails } from '../js/api/prices.js';

const cards = [
  { id: 'EN_x-1', keys: ['normal', 'reverse'] },
  { id: 'EN_x-2', keys: ['holo'] },
  { id: 'EN_x-3', keys: ['normal', 'reverse'] },
  { id: 'EN_x-4', keys: [] },
];
const prices = new Map([
  [
    'EN_x-1',
    new Map([
      ['normal', 1],
      ['reverse', 3],
    ]),
  ],
  ['EN_x-2', new Map([['holo', 10]])],
  [
    'EN_x-3',
    new Map([
      ['reverse', 5],
      ['normal.jumbo', 0.5],
    ]),
  ], // jumbo: not on the checklist
]);
const total = (amount, priced, unpriced) => ({ amount, priced, unpriced });

test('prints tracked: ticked prints one by one, the cheapest where none is named', () => {
  const t = setTotals(cards, prices, new Set(['EN_x-1', 'EN_x-3', 'EN_y-1']), new Set(['EN_x-1#normal', 'EN_x-1#reverse']), {
    perPrint: true,
  });
  assert.deepEqual(t, { have: total(9, 3, 0), missing: total(10, 1, 1), one: total(16, 3, 1), every: total(19, 4, 2) });
});

test('versions not counted: the ones named still have their price, and there is no total of all versions', () => {
  const t = setTotals(cards, prices, new Set(['EN_x-1']), new Set(['EN_x-1#reverse']));
  assert.deepEqual(t.have, total(3, 1, 0));
  assert.deepEqual(t.missing, total(15, 2, 1));
  assert.equal(t.every, null);
});

test("a ticked print without a price is counted, not given another print's", () => {
  const t = setTotals(cards, prices, new Set(['EN_x-3']), new Set(['EN_x-3#normal']), { perPrint: true });
  assert.deepEqual(t.have, total(0, 0, 1));
});

test('two prints on one price line cost that much each', () => {
  const p = { cardmarket: { idProduct: 1, trend: 7, 'trend-holo': 0 } };
  const d = {
    set: { id: 'neo1' },
    variants: { holo: true, firstEdition: true },
    pricing: p,
    variants_detailed: [
      { type: 'holo', pricing: p },
      { type: 'holo', stamp: ['1st-edition'], pricing: p },
    ],
  };
  assert.deepEqual(
    [...pricesByPrint(d, 'eur')],
    [
      ['holo', 7],
      ['holo.1st-edition', 7],
    ],
  );
  assert.equal(pricesByPrint(null, 'eur').size, 0);
});

test('a wrong trend does not make a set worth less', () => {
  const p = { cardmarket: { idProduct: 1, trend: 0.02, low: 27, avg1: 120, avg7: 205.53, avg30: 398.72 } };
  const d = { set: { id: 'ecard1' }, variants: { holo: true }, pricing: p, variants_detailed: [{ type: 'holo', pricing: p }] };
  assert.deepEqual([...pricesByPrint(d, 'eur', 'trend')], [['holo', 205.53]]);
});

const ids = Array.from({ length: 40 }, (_, i) => `EN_x-${i}`);
const tick = () => new Promise(r => setTimeout(r, 1));

test('a set is read once a card, a few at a time', async () => {
  let now = 0,
    most = 0,
    last = 0;
  const asked = [];
  const get = async id => {
    asked.push(id);
    most = Math.max(most, ++now);
    await tick();
    now--;
    if (id === 'EN_x-7') throw new Error('timeout');
    return id === 'EN_x-8' ? null : { id };
  };
  const r = await getSetPriceDetails(ids, {
    get,
    onProgress: n => {
      last = n;
    },
  });
  assert.deepEqual([asked.length, new Set(asked).size, most, last], [40, 40, 6, 40]);
  assert.deepEqual([r.failed, r.details.size, r.details.get('EN_x-8')], [1, 39, null]);
});

test('it stops when TCGdex keeps failing, and when told to', async () => {
  let n = 0;
  const down = async () => {
    n++;
    await tick();
    throw new Error('down');
  };
  await assert.rejects(getSetPriceDetails(ids, { get: down }), /TCGdex failed/);
  assert.ok(n <= 16, `${n} requests`);

  const stop = new AbortController();
  let m = 0;
  const get = async () => {
    if (++m === 6) stop.abort();
    await tick();
    return {};
  };
  await assert.rejects(getSetPriceDetails(ids, { signal: stop.signal, get }));
  assert.equal(m, 6);
});

test('the most expensive missing cards, each at its cheapest; one without a price is left out', () => {
  assert.deepEqual(dearest(cards, prices, 2), [
    { id: 'EN_x-2', amount: 10 },
    { id: 'EN_x-3', amount: 5 },
  ]);
  assert.deepEqual(
    dearest(cards, prices).map(c => c.id),
    ['EN_x-2', 'EN_x-3', 'EN_x-1'],
  );
});

test('a binder counts every chosen version as a place of its own', () => {
  const places = [
    { id: 'EN_x-1', keys: ['normal'], owned: true },
    { id: 'EN_x-1', keys: ['reverse'], owned: false },
    { id: 'EN_x-2', keys: [], owned: false },
    { id: 'EN_x-4', keys: [], owned: false },
  ];
  assert.deepEqual(placeTotals(places, prices), { have: total(1, 1, 0), missing: total(13, 2, 1), one: total(14, 3, 1), every: null });
});

test('a binder card you have without a version is worth its cheapest one, once', () => {
  const place = key => ({ id: 'EN_x-1', keys: [key], owned: false, unnamed: true });
  const t = placeTotals([place('normal'), place('reverse')], prices);
  assert.deepEqual(t.have, total(1, 1, 0));
  assert.deepEqual(t.missing, total(4, 2, 0)); // both versions are still to be picked
});

test('a card and its translations are one lookup, and one TCGdex cannot price is none', () => {
  const ids = list => list.map(id => ({ id, keys: [] }));
  assert.equal(lookups(ids(['EN_sv05-1', 'DE_sv05-1', 'FR_sv05-1', 'JP_wild-force_1'])), 2);
  assert.equal(lookups(ids(['KR_sv05-1'])), 0); // an old tick on an English card
  assert.equal(lookups(ids(['KR_sv05-1']), { ownSet: true }), 1);
});

test('a total is read at a glance: no cents from 100', () => {
  assert.equal(formatTotal(4142.67, 'eur', 'en'), '€4,143');
  assert.equal(formatTotal(0.08, 'eur', 'en'), '€0.08');
});

test('a card with several versions has a cheapest and a most expensive one', () => {
  const prices = new Map([
    [
      'a',
      new Map([
        ['normal', 0.05],
        ['reverse', 0.4],
      ]),
    ],
  ]);
  assert.equal(cheapestOf({ id: 'a', keys: ['normal', 'reverse'] }, prices), 0.05);
  assert.equal(dearestOf({ id: 'a', keys: ['normal', 'reverse'] }, prices), 0.4);
  assert.equal(dearestOf({ id: 'a', keys: ['holo'] }, prices), null);
});
