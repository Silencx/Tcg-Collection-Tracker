// Which English cards get a hosted scan (tools/lib/en-images.mjs), and the committed files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { planEnImages, ptcgCardsBySet } from '../tools/lib/en-images.mjs';
import { imagePath } from '../js/api/local-images.js';

const pic = f => ({ small: `https://images.pokemontcg.io/${f}.png` });
const ours = (set, number, name) => ({ set, number, name });
const plan = (cards, sets) => planEnImages(cards, new Map(Object.entries(sets)));

test('a picture needs the same set, number and name', () => {
  const { plan: got, left } = plan(
    [ours('a', '001', 'Pikachu'), ours('a', '2', 'Raichu'), ours('a', '3', 'Eevee'), ours('b', '1', 'Mew')],
    {
      a: [
        { number: '1', name: 'Pikachu', images: pic('a/1') },
        { number: '2', name: 'Pichu', images: pic('a/2') },
        { number: '9', name: 'Eevee', images: pic('a/9') },
      ],
    },
  );
  assert.deepEqual(got, [{ key: 'en/a/001', id: 'a-001', url: 'https://images.pokemontcg.io/a/1.png' }]);
  assert.deepEqual(left, [
    { id: 'a-2', why: 'another name' },
    { id: 'a-3', why: 'number not listed' },
    { id: 'b-1', why: 'set not in pokemon-tcg-data' },
  ]);
});

test('Basic Energy is the same card worded two ways', () => {
  const theirs = [{ number: '2', name: 'Basic Fire Energy', images: pic('sve/2') }];
  assert.equal(plan([ours('sve', '002', 'Fire Energy')], { sve: theirs }).plan.length, 1);
});

test('Classic Collection is matched by name, but never by a name two cards share', () => {
  const theirs = [
    { number: '15', name: 'Venusaur', images: pic('cel25c/15_A1') },
    { number: '15', name: 'Claydol', images: pic('cel25c/15_A4') },
  ];
  const one = plan([ours('cel25cc', 'CC003', 'Venusaur')], { cel25cc: theirs }).plan;
  assert.deepEqual(
    one.map(p => p.url),
    [theirs[0].images.small],
  );
  assert.equal(plan([ours('cel25cc', 'CC003', 'Venusaur'), ours('cel25cc', 'CC004', 'Venusaur')], { cel25cc: theirs }).plan.length, 0);
});

test("the Unown of TCGdex's own set are found in Unseen Forces", () => {
  const got = plan([ours('exu', '%3F', 'Unown'), ours('exu', 'A', 'Unown')], {
    ex10: [
      { number: '?', name: 'Unown', images: pic('ex10/question') },
      { number: 'A', name: 'Unown', images: pic('ex10/A') },
    ],
  }).plan;
  assert.deepEqual(Object.fromEntries(got.map(({ id, key, url }) => [id, [key, url.split('/').pop()]])), {
    'exu-%3F': ['en/exu/_3f', 'question.png'],
    'exu-A': ['en/exu/A', 'A.png'],
  });
});

test('a picture on another host is left alone', () => {
  const theirs = [{ number: '1', name: 'N', images: { small: 'https://images.scrydex.com/pokemon/a-1/small' } }];
  assert.equal(plan([ours('a', '1', 'N')], { a: theirs }).left[0].why, 'picture on another host');
});

test('several of their sets can be one of ours', () => {
  const got = ptcgCardsBySet(
    [{ id: 'x' }, { id: 'xsv' }, { id: 'y' }],
    new Map([
      ['x', [1]],
      ['xsv', [2]],
      ['y', [3]],
    ]),
    new Map([
      ['x', 'a'],
      ['xsv', 'a'],
      ['y', null],
    ]),
  );
  assert.deepEqual([...got], [['a', [1, 2]]]);
});

test('every hosted English scan in the manifest is a file, and every file is in the manifest', () => {
  const root = new URL('../', import.meta.url);
  const { images } = JSON.parse(readFileSync(new URL('data/img-index.json', root), 'utf8'));
  const listed = Object.entries(images).filter(([name]) => name.startsWith('en/'));
  assert.ok(listed.length > 800);
  assert.ok(listed.every(([, e]) => ['pokemon-tcg-data', 'limitless'].includes(e.source)));
  const paths = listed.flatMap(([name, e]) => Object.entries(e.sizes).map(([size, ext]) => imagePath(name, size, ext)));
  for (const p of paths) assert.ok(existsSync(new URL(p, root)), p);
  const onDisk = readdirSync(new URL('img/en/', root)).flatMap(d =>
    readdirSync(new URL(`img/en/${d}/`, root)).map(f => `img/en/${d}/${f}`),
  );
  assert.deepEqual(onDisk.sort(), paths.sort());
});
