// My binder: what you chose, what of it you have, and the changes to both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { binderCount, binderPlaces, changeChosen, groupCards, inBinderView, ownAll, tickPlaces } from '../js/ui/binder-model.js';
import { printKey, printOfKey, printsOf } from '../js/ui/prints-model.js';
import { changeLabel, copyTicks, revertTicks, ticksChanged } from '../js/ticks-model.js';

const make = (cards, prints = [], owned = [], ownedPrints = []) => ({
  cards: new Set(cards),
  prints: new Set(prints),
  owned: { cards: new Set(owned), prints: new Set(ownedPrints) },
});
const flat = l => [l.cards, l.prints, l.owned.cards, l.owned.prints].map(s => [...s].sort());

test('without print tracking a card is one place, whatever prints were chosen', () => {
  const l = make(['a', 'b'], ['a#holo', 'a#reverse'], ['a']);
  assert.deepEqual(binderCount(l, false), { owned: 1, total: 2 });
});

test('with print tracking every chosen print is a place, and a card without one is one', () => {
  const l = make(['a', 'b'], ['a#holo', 'a#reverse'], ['a', 'b'], ['a#holo']);
  assert.deepEqual(binderPlaces(l, true), [
    { cardId: 'a', key: 'holo', state: 'owned' },
    { cardId: 'a', key: 'reverse', state: 'missing' },
    { cardId: 'b', key: null, state: 'owned' },
  ]);
  assert.deepEqual(binderCount(l, true), { owned: 2, total: 3 });
});

test('a card you have without a named print is under Missing, with one chosen print or two', () => {
  for (const prints of [['a#holo'], ['a#holo', 'a#reverse']]) {
    const l = make(['a'], prints, ['a']);
    assert.ok(binderPlaces(l, true).every(p => p.state === 'unnamed'));
    assert.equal(binderCount(l, true).owned, 0);
  }
  assert.deepEqual(
    ['all', 'missing', 'owned', 'unnamed'].map(v => inBinderView(v, 'unnamed')),
    [true, true, false, true],
  );
  assert.equal(inBinderView('owned', 'unnamed', true), true, 'the card itself is owned');
});

test('an owned mark on a card that is not chosen is ignored', () => {
  const l = make(['a'], [], ['a', 'gone'], ['gone#holo']);
  assert.deepEqual(binderCount(l, true), { owned: 1, total: 1 });
});

test('ticking and unticking keeps card and prints in step, and what was chosen as it was', () => {
  const l = make(['a'], ['a#holo', 'a#reverse']);
  tickPlaces(l, 'a', ['holo'], true);
  assert.deepEqual(flat(l), [['a'], ['a#holo', 'a#reverse'], ['a'], ['a#holo']]);
  tickPlaces(l, 'a', ['holo'], false);
  assert.deepEqual(flat(l), [['a'], ['a#holo', 'a#reverse'], [], []]);
  tickPlaces(l, 'a', [null], true);
  assert.deepEqual(flat(l), [['a'], ['a#holo', 'a#reverse'], ['a'], []]);
});

test('what you take out is no longer owned, and choosing it again starts at missing', () => {
  const l = make(['a', 'b'], ['a#holo', 'a#reverse'], ['a', 'b'], ['a#holo']);
  changeChosen(l, () => l.prints.delete('a#holo'));
  assert.deepEqual(flat(l), [['a', 'b'], ['a#reverse'], ['b'], []]);
  changeChosen(l, () => l.cards.delete('b'));
  changeChosen(l, () => l.cards.add('b'));
  assert.deepEqual(binderCount(l, true), { owned: 0, total: 2 });
});

test('one undo brings back chosen and owned together', () => {
  const l = make(['a', 'b'], ['a#holo'], ['a'], ['a#holo']);
  const was = flat(l),
    before = copyTicks(l);
  changeChosen(l, () => {
    l.cards.clear();
    l.prints.clear();
  });
  const change = ticksChanged(before, l);
  assert.deepEqual(flat(l), [[], [], [], []]);
  assert.equal(changeLabel(change, ['Added', 'Removed']), 'Removed 2 cards');
  revertTicks(l, change);
  assert.deepEqual(flat(l), was);
});

test('undoing "add" also drops an owned mark made since on those cards', () => {
  const l = make(['a']);
  const before = copyTicks(l);
  changeChosen(l, () => l.cards.add('b'));
  const change = ticksChanged(before, l);
  tickPlaces(l, 'a', [null], true);
  tickPlaces(l, 'b', [null], true);
  revertTicks(l, change);
  assert.deepEqual(flat(l), [['a'], [], ['a'], []]);
});

test('"I have all of them" owns every chosen place, and undo takes exactly that back', () => {
  const l = make(['a', 'b'], ['a#holo', 'a#reverse'], ['b']);
  const before = copyTicks(l.owned);
  ownAll(l);
  assert.deepEqual(binderCount(l, true), { owned: 3, total: 3 });
  revertTicks(l.owned, ticksChanged(before, l.owned));
  assert.deepEqual(flat(l), [['a', 'b'], ['a#holo', 'a#reverse'], ['b'], []]);
});

const card = (id, pokeName, setId, releaseDate, localId) => ({ id, pokeName, setId, setName: setId, releaseDate, localId, lang: 'EN' });
const cards = [
  card('1', 'Mew', 'new', '2024/01/01', '10'),
  card('2', 'Pikachu', 'new', '2024-01-01', '9'),
  card('3', 'Pikachu', 'old', '1999-01-09', '58'),
  card('4', null, 'lost', '', '1'),
];
const by = { newestFirst: false, dexOf: n => ({ Pikachu: 25, Mew: 151 })[n], langs: ['EN'] };
const order = more => groupCards(cards, { ...by, ...more }).map(g => `${g.title}: ${g.cards.map(c => c.id)}`);

test('groups go by Pokémon number or by set, and cards without data are last, never left out', () => {
  assert.deepEqual(order({ sort: 'poke' }), ['Pikachu: 3,2', 'Mew: 1', 'Cards without data: 4']);
  assert.deepEqual(order({ sort: 'set' }), ['old: 3', 'new: 2,1', 'Cards without data: 4']);
  assert.deepEqual(order({ sort: 'set', newestFirst: true }), ['new: 2,1', 'old: 3', 'Cards without data: 4']);
});

test('a chosen print has a readable name while its card has no print data', () => {
  assert.deepEqual(printOfKey('reverse'), { key: 'reverse', short: 'RH', label: printsOf({ reverse: true })[0].label });
  const jumbo = printOfKey(printKey({ type: 'holo', size: 'jumbo' }));
  assert.deepEqual([jumbo.short, jumbo.label], ['H J', 'Holo · Jumbo']);
});
