// The lines about a card in the large window: api/card-details-model.js, and how it leans: ui/tilt.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailRows, setIdOf } from '../js/api/card-details-model.js';
import { leanOf } from '../js/ui/tilt.js';

const budew = {
  category: 'Pokemon',
  illustrator: 'Yoriyuki Ikegami',
  rarity: 'Common',
  dexId: [406],
  hp: 30,
  types: ['Grass'],
  regulationMark: 'H',
  set: { cardCount: { official: 131, total: 180 } },
};

test('everything there is about a card', () => {
  assert.deepEqual(detailRows(budew, { num: '#004', released: '2025/01/17' }), [
    ['Card number', '004 of 131'],
    ['Pokédex number', '406'],
    ['Rarity', 'Common'],
    ['Type', 'Grass'],
    ['HP', '30'],
    ['Regulation mark', 'H'],
    ['Released', '2025-01-17'],
    ['Illustrator', 'Yoriyuki Ikegami'],
  ]);
});

test('before the answer, and without one, what the app knows itself', () => {
  assert.deepEqual(detailRows(null, { num: '#004', dex: 406 }), [
    ['Card number', '004'],
    ['Pokédex number', '406'],
  ]);
});

test('a Trainer has its kind, "None" is no rarity, and a promo number counts to nothing', () => {
  const card = { category: 'Trainer', trainerType: 'Supporter', rarity: 'None', set: { cardCount: { official: 131 } } };
  assert.deepEqual(detailRows(card, { num: '#SWSH123' }), [
    ['Card number', 'SWSH123'],
    ['Type', 'Trainer · Supporter'],
  ]);
  assert.deepEqual(detailRows({ set: { cardCount: { official: 0 } } }, { num: '#12' }), [['Card number', '12']]);
});

test('the set of a card by its id', () => {
  assert.equal(setIdOf('EN_sv08.5-004'), 'sv08.5');
  assert.equal(setIdOf('KR_SV8a-001'), 'SV8a');
  assert.equal(setIdOf('JP_wild-force_12'), null);
});

test('the card leans away from the corner the mouse is in, and not from the middle', () => {
  assert.deepEqual(leanOf(0.5, 0.5), { rx: 0, ry: 0 });
  assert.deepEqual(leanOf(1, 0), { rx: 9, ry: 9 });
});
