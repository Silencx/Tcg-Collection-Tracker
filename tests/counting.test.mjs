// What a list counts: cards in Just the card, versions in Stacked and Split. The number at the
// top, the one at Missing and what Missing shows must be the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { binderCount, inBinderView, placeStates, chosenKeys } from '../js/ui/binder-model.js';
import { inTickView, printTotals } from '../js/ui/prints-model.js';
import { setTally, versionTally } from '../js/ui/setmode-model.js';
import { setTotals, placeTotals } from '../js/ui/set-total-model.js';

// One card of three versions with two of them, one of two without a version, one version, one
// whose versions are not known, and one that is missing.
const CARDS = [
  { id: 'EN_s-1', keys: ['normal', 'reverse', 'holo'] },
  { id: 'EN_s-2', keys: ['normal', 'reverse'] },
  { id: 'EN_s-3', keys: ['holo'] },
  { id: 'EN_s-4', keys: [] },
  { id: 'EN_s-5', keys: ['normal', 'reverse'] },
];
const ticks = () => ({ cards: new Set(['EN_s-1', 'EN_s-2', 'EN_s-3', 'EN_s-4']), prints: new Set(['EN_s-1#normal', 'EN_s-1#holo']) });
const tally = t =>
  setTally(
    t.cards,
    's',
    'EN',
    5,
    CARDS.map(c => c.id.slice(5)),
  );

test('Just the card counts cards, whatever versions are named', () => {
  const t = ticks();
  assert.deepEqual([tally(t).cards, tally(t).total], [4, 5]);
  t.prints.clear();
  assert.equal(tally(t).cards, 4);
});

test('Stacked and Split count versions; one version, or none known, is one; without a version is none', () => {
  const t = ticks();
  // 2 of 3, 0 of 2, 1 of 1, 1 of 1, 0 of 2
  assert.deepEqual(versionTally(tally(t), CARDS, t), { have: 4, total: 9, unnamed: 1 });
  const sums = CARDS.map(c => printTotals(t.cards, t.prints, c.id, c.keys));
  assert.deepEqual([sums.reduce((n, s) => n + s[1], 0), sums.reduce((n, s) => n + s[0], 0)], [4, 9], 'a master set the same way');
});

test('a card a set counts but does not list stays one', () => {
  const t = ticks();
  t.cards.add('EN_s-99');
  const got = setTally(
    t.cards,
    's',
    'EN',
    8,
    CARDS.map(c => c.id.slice(5)),
  );
  assert.deepEqual([got.cards, got.total], [5, 8]);
  assert.deepEqual(versionTally(got, CARDS, t), { have: 5, total: 12, unnamed: 1 });
});

test('a set of unknown size stays unknown', () => {
  assert.equal(versionTally({ cards: 1, total: null }, [], ticks()).total, null);
});

test('Missing shows as many as its number says, and no more', () => {
  const { cards, prints } = ticks();
  // Split: a tile for each version, or for the card
  const tiles = CARDS.flatMap(c => (c.keys.length > 1 ? c.keys.map(key => [c, key]) : [[c, undefined]]));
  const shown = view => tiles.filter(([c, key]) => inTickView(view, cards, prints, c.id, key, c.keys)).length;
  assert.equal(shown('missing'), 9 - 4);
  assert.equal(shown('owned'), 4);
  // Stacked: the cards with one of those
  const some = view => CARDS.filter(c => inTickView(view, cards, prints, c.id, undefined, c.keys)).map(c => c.id.slice(5));
  assert.deepEqual(some('missing'), ['1', '2', '5']);
  assert.deepEqual(some('unnamed'), ['2'], 'the line about cards without a version');
});

test('a binder counts the versions you chose in the same way', () => {
  const lists = {
    cards: new Set(['a', 'b', 'any']),
    prints: new Set(['a#normal', 'a#reverse', 'b#holo']),
    owned: { cards: new Set(['a', 'b', 'any']), prints: new Set(['a#reverse']) },
  };
  assert.deepEqual(binderCount(lists, false), { owned: 3, total: 3 });
  assert.deepEqual(binderCount(lists, true), { owned: 2, total: 4 });
  const stateOf = placeStates(lists, true),
    places = [...chosenKeys(lists)].flatMap(([id, keys]) => keys.map(k => stateOf(id, k)));
  assert.equal(places.filter(s => inBinderView('missing', s)).length, 2);
  assert.equal(places.filter(s => inBinderView('unnamed', s)).length, 1);
});

test('looking at another view changes nothing in the ticks', () => {
  const t = ticks(),
    before = JSON.stringify([[...t.cards], [...t.prints]]);
  versionTally(tally(t), CARDS, t);
  for (const c of CARDS)
    for (const view of ['all', 'missing', 'owned', 'unnamed']) inTickView(view, t.cards, t.prints, c.id, c.keys[0], c.keys);
  assert.equal(JSON.stringify([[...t.cards], [...t.prints]]), before);
});

test('Worth is the same in every view: the price of the versions named, else of the cheapest', () => {
  const prices = new Map([
    [
      'EN_s-1',
      new Map([
        ['normal', 1],
        ['reverse', 3],
        ['holo', 20],
      ]),
    ],
    [
      'EN_s-2',
      new Map([
        ['normal', 2],
        ['reverse', 4],
      ]),
    ],
  ]);
  const { cards, prints } = ticks(),
    two = CARDS.slice(0, 2);
  for (const perPrint of [false, true]) assert.equal(setTotals(two, prices, cards, prints, { perPrint }).have.amount, 1 + 20 + 2);
  const place = { id: 'EN_s-1', keys: ['normal', 'reverse'], owned: true };
  assert.equal(placeTotals([{ ...place, named: ['reverse'] }], prices).have.amount, 3);
  assert.equal(placeTotals([{ ...place, named: [] }], prices).have.amount, 1);
});
