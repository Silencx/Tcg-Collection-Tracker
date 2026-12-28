// js/ui/also-in-model.js: which other collections a card is in. It reads, and never claims
// that a card is NOT somewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alsoIn, readAlsoIn, statusLines } from '../js/ui/also-in-model.js';

const pair = (cards = [], prints = []) => ({ cards: new Set(cards), prints: new Set(prints) });
const lists = ({ master = pair(), set = pair(), tms = pair(), owned = pair() } = {}) => ({
  masters: [{ id: 'main', name: 'Mew', ...master }],
  set,
  binders: [{ id: 'main', name: 'My binder', ...tms, owned }],
});
const by = { setName: (id, badge) => (id === 'sv03.5' ? (badge === 'DE' ? '151 (deutsch)' : '151') : id), byPrint: true };
const places = (id, here, l, opts = by) => alsoIn(id, here === 'set' ? here : `${here}:main`, l, opts);

test('names the set, the print and the binder', () => {
  const have = lists({
    set: pair(['EN_sv03.5-199'], ['EN_sv03.5-199#reverse', 'EN_sv03.5-1990#holo']),
    tms: pair(['EN_sv03.5-199']),
    owned: pair(['EN_sv03.5-199']),
  });
  assert.deepEqual(places('EN_sv03.5-199', 'master', have), ['151 (Reverse holo)', 'My binder']);
});

test('a German card matches a German tick, not the English one', () => {
  const have = lists({ set: pair(['DE_sv03.5-199'], ['DE_sv03.5-199#holo']) });
  assert.deepEqual(places('DE_sv03.5-199', 'master', have), ['151 (deutsch) (Holo)']);
  assert.deepEqual(places('EN_sv03.5-199', 'master', have), []);
});

test('the collection you are in is not named', () => {
  const all = pair(['EN_sv05-010']);
  const have = lists({ master: all, set: all, tms: all, owned: all });
  assert.deepEqual(places('EN_sv05-010', 'master', have), ['sv05', 'My binder']);
  assert.deepEqual(places('EN_sv05-010', 'set', have), ['Master set “Mew”', 'My binder']);
  assert.deepEqual(places('EN_sv05-010', 'tms', have), ['sv05', 'Master set “Mew”']);
});

test('a card you only chose for the binder is not reported, nor an owned mark on one not chosen', () => {
  assert.deepEqual(places('EN_sv05-010', 'set', lists({ tms: pair(['EN_sv05-010']) })), []);
  assert.deepEqual(places('EN_sv05-010', 'set', lists({ owned: pair(['EN_sv05-010']) })), []);
});

test('in the binder only the chosen prints you have count', () => {
  const tms = pair(['EN_sv05-010'], ['EN_sv05-010#normal', 'EN_sv05-010#reverse']);
  const with_ = (...prints) => lists({ tms, owned: pair(['EN_sv05-010'], prints) });
  assert.deepEqual(places('EN_sv05-010', 'set', with_('EN_sv05-010#reverse')), ['My binder (Reverse holo)']);
  assert.deepEqual(places('EN_sv05-010', 'set', with_('EN_sv05-010#holo')), []);
  assert.deepEqual(places('EN_sv05-010', 'set', with_()), ['My binder']);
  // Without tracking prints the card is what counts.
  assert.deepEqual(places('EN_sv05-010', 'set', with_('EN_sv05-010#holo'), { ...by, byPrint: false }), ['My binder']);
});

test('an Asian card has one id in every collection', () => {
  const all = pair(['TW_S4-001']);
  const have = lists({ master: all, set: all, tms: all, owned: all });
  assert.deepEqual(places('TW_S4-001', 'set', have), ['Master set “Mew”', 'My binder']);
  assert.deepEqual(places('TW_S4-001', 'master', have), ['S4', 'My binder']);
  // A tick from before, on the English card, is not that card.
  assert.deepEqual(places('TW_S4-001', 'set', lists({ master: pair(['TW_swsh4-001']) })), []);
});

test('Japanese cards: Sets has none', () => {
  const have = lists({ tms: pair(['JP_sv2a-25']), owned: pair(['JP_sv2a-25']) });
  assert.deepEqual(places('JP_sv2a-25', 'master', have), ['My binder']);
});

test('only an answer counts as one', () => {
  assert.equal(readAlsoIn('on'), true);
  assert.equal(readAlsoIn('off'), false);
  for (const v of [null, '', 'yes']) assert.equal(readAlsoIn(v), null);
});

test('with more than one Master set each is named, and only the one you are in is not', () => {
  const have = pair(['EN_sv05-010'], ['EN_sv05-010#holo']);
  const l = lists({ master: have });
  l.masters.push({ id: 'b', name: 'Clay', ...have }, { id: 'c', name: 'Empty', ...pair() });
  assert.deepEqual(alsoIn('EN_sv05-010', 'master:b', l, by), ['Master set “Mew” (Holo)']);
  assert.deepEqual(alsoIn('EN_sv05-010', 'tms:main', l, by), ['Master set “Mew” (Holo)', 'Master set “Clay” (Holo)']);
});

test('and so are binders', () => {
  const have = { ...pair(['EN_sv05-010']), owned: pair(['EN_sv05-010']) };
  const l = lists({});
  l.binders = [
    { id: 'main', name: 'My binder', ...have },
    { id: 'b', name: 'Trade', ...have },
    { id: 'c', name: 'Wishes', ...pair(['EN_sv05-010']), owned: pair() },
  ];
  assert.deepEqual(alsoIn('EN_sv05-010', 'tms:b', l, by), ['Binder “My binder”']);
  assert.deepEqual(alsoIn('EN_sv05-010', 'set', l, by), ['Binder “My binder”', 'Binder “Trade”']);
});

test('what search says: owned, missing, or in no list', () => {
  assert.deepEqual(statusLines({ owned: ['151'], missing: ['My binder', 'Master sets'] }), [
    'Owned in: 151',
    'Missing in: My binder · Master sets',
  ]);
  assert.deepEqual(
    statusLines({ owned: [], missing: [], unsure: ['My binder'] }),
    ['In: My binder'],
    'a binder that does not know what you have',
  );
  assert.deepEqual(statusLines({ owned: [], missing: [] }), ['Not in your lists']);
});
