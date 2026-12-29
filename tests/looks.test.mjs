// Which cards have the same picture (data/looks.json), and a master set in that order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { byPicture, lookOf, readLooks, samePictures } from '../js/api/looks-model.js';
import { AREA, COPY_BYTES, SAME, groupsOf, likeness, packIds, packLooks, poolsBy, samePairs } from '../tools/lib/looks.mjs';

/** A made-up picture, moved by (dx, dy); `seed` decides which picture. */
function copy(seed, { dx = 0, dy = 0, light = 1 } = {}) {
  const out = new Uint8Array(COPY_BYTES);
  for (let y = 0; y < AREA.h; y++)
    for (let x = 0; x < AREA.w; x++)
      for (let c = 0; c < 3; c++)
        out[(y * AREA.w + x) * 3 + c] = (120 + 90 * Math.sin(((x + dx) * (seed + c)) / 7) * Math.cos(((y + dy) * (seed + 1)) / 9)) * light;
  return out;
}

test('the same picture is found when it is moved a little or is darker, another one is not', () => {
  assert.ok(likeness(copy(2), copy(2, { dx: 1, dy: 2 })) > 0.95);
  assert.ok(likeness(copy(2), copy(2, { light: 0.7 })) > 0.95);
  assert.ok(likeness(copy(2), copy(5)) < SAME);
});

test('only pairs with a new card are compared', () => {
  const card = (id, isNew) => ({ id, isNew, copy: copy(3) });
  assert.deepEqual(samePairs([card('a', false), card('b', false), card('c', true)]), [['a', 'c'], ['b', 'c']]); // prettier-ignore
});

test('groups are chains of pairs, and come back from the file', () => {
  const groups = groupsOf([['base1-58', 'JP_expansion-pack_n-pikachu'], ['xy12-35', 'base1-58'], ['sv01-1', 'sv01-2']]); // prettier-ignore
  assert.deepEqual(groups.map(g => g.length).sort(), [2, 3]);
  const looks = readLooks({ builtAt: 'x', looks: packLooks(groups) });
  assert.equal(looks.size, 5);
  assert.equal(looks.get('base1-58'), looks.get('JP_expansion-pack_n-pikachu'));
  assert.equal(looks.get('base1-58'), looks.get('xy12-35'));
  assert.notEqual(looks.get('base1-58'), looks.get('sv01-1'));
  assert.deepEqual(packLooks(groups), packLooks([...groups].reverse()), 'the order does not matter');
  assert.deepEqual(packIds(['a-10', 'a-2', 'JP_x_n-y']), { a: '2 10', JP_x: 'n-y' });
});

test('cards are compared within their Pokémon, or their name when they have none', () => {
  const pools = poolsBy([{ name: 'Pikachu', dex: 25 }, { name: 'Mr. Mime', dex: 122 }, { name: 'Zekrom', dex: 644 }]); // prettier-ignore
  assert.deepEqual(pools('Pikachu & Zekrom GX'), ['25', '644']);
  assert.deepEqual(pools("Team Rocket's Mr. Mime Lv.20"), ['122']);
  assert.deepEqual(pools('Anything', [7]), ['7']);
  assert.deepEqual(pools("Professor's Research"), pools('Professor’s research'));
});

test('a card has the picture of its English or Japanese one', () => {
  const files = { looks: new Map([['sv05-3', 'a'], ['JP_cyber-judge_3', 'a']]), codes: { SV5M: 'cyber-judge' } }; // prettier-ignore
  assert.equal(lookOf('EN_sv05-3', files), '#a');
  assert.equal(lookOf('DE_sv05-3', files), '#a');
  assert.equal(lookOf('JP_cyber-judge_3', files), '#a');
  assert.equal(lookOf('TH_SV5M-003', files), '#a');
  assert.equal(lookOf('TH_SV5M-004', files), 'JP_cyber-judge_4', 'with the Japanese card, also when that is on its own');
  assert.equal(lookOf('FR_sv05-9', files), lookOf('EN_sv05-9', files));
  assert.equal(lookOf('FR_sv05-9', null), 'sv05-9', 'without the file languages are still together');
});

test('the same picture is together, oldest card first, and pictures go by their first card', () => {
  const c = (id, look, date) => ({ id, look, date });
  const cards = [c('reprint', 'a', 30), c('b1', 'b', 20), c('first', 'a', 10), c('undated', 'd', NaN)];
  const order = newest => byPicture(cards, newest).map(x => x.id);
  assert.deepEqual(order(false), ['first', 'reprint', 'b1', 'undated']);
  assert.deepEqual(order(true), ['b1', 'first', 'reprint', 'undated']);
  const same = [c('EN', 'a', 5), c('DE', 'a', 5), c('FR', 'a', 5)];
  assert.deepEqual(byPicture(same, true).map(x => x.id), ['EN', 'DE', 'FR']); // prettier-ignore
  const bare = [{ ...c('none', 'a', 99), bare: true }, ...cards];
  assert.deepEqual(
    byPicture(bare, true).map(x => x.id),
    ['b1', 'first', 'reprint', 'undated', 'none'],
    'no picture: last',
  );
});

test('in any order the same pictures go to where the first of them stood', () => {
  const c = (id, look) => ({ id, look });
  const sorted = [c('Mew 1', 'a'), c('Mew 2', 'b'), c('Mew 3', 'a'), c('Seedot 1', 'c'), c('Seedot 2', 'b')];
  assert.deepEqual(
    samePictures(sorted).map(x => x.id),
    ['Mew 1', 'Mew 3', 'Mew 2', 'Seedot 2', 'Seedot 1'],
  );
});

test('the committed file is built, and has pictures on more than one card', () => {
  const file = new URL('../data/looks.json', import.meta.url);
  assert.ok(existsSync(file));
  const looks = readLooks(JSON.parse(readFileSync(file, 'utf8')));
  const count = new Map();
  for (const look of looks.values()) count.set(look, (count.get(look) || 0) + 1);
  assert.ok(looks.size > 10000 && [...count.values()].every(n => n > 1));
  // Base Set's Pikachu is in Evolutions again.
  assert.equal(looks.get('base1-58'), looks.get('xy12-35'));
});
