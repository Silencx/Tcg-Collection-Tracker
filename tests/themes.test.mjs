// data/themes.json, and the search that finds illustrators and themes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { idsOfPart, inParts, nameHasWord, readThemes, searchParts, styleOf } from '../js/api/themes-model.js';
import { themesBody } from '../tools/lib/themes.mjs';

const CARDS = [
  { id: 'base1-4', illustrator: 'Miki Tanaka', rarity: 'Rare' },
  { id: 'base1-10', illustrator: 'Miki Tanaka', rarity: 'Common' },
  { id: 'sv05-001', illustrator: 'MikiTanaka', rarity: 'Radiant Rare' },
  { id: 'A1-001', illustrator: 'Miki Tanaka', rarity: 'Rare' },
  { id: 'sv05-002', illustrator: 'Yuka Morii', rarity: 'None' },
  { id: 'sv05-003', illustrator: null, rarity: null },
];
const body = themesBody(CARDS, id => !id.startsWith('A1'));

test('one entry for a name however it is spelled, and no card of the phone game', () => {
  assert.deepEqual(body.artists, { 'Miki Tanaka': { base1: '4 10', sv05: '001' }, 'Yuka Morii': { sv05: '002' } });
  assert.deepEqual(body.rarities, { Rare: { base1: '4' }, 'Radiant Rare': { sv05: '001' } });
  assert.equal(body.cards, 4);
});

const themes = readThemes({ ...body, builtAt: 'x' });

test('a part finds its cards, by any spelling of the name', () => {
  assert.deepEqual([...idsOfPart(themes, ['artist', 'MikiTanaka'])], ['base1-4', 'base1-10', 'sv05-001']);
  assert.equal(idsOfPart(themes, ['artist', 'Nobody']).size, 0);
  assert.equal(idsOfPart(null, ['artist', 'Yuka Morii']).size, 0);
  assert.ok(inParts([['word', 'Rocket']], { id: 'x', name: 'Team Rocket’s Zapdos ex' }, null));
});

test('a word is a whole word', () => {
  assert.ok(nameHasWord("Rocket's Mewtwo ex", 'rocket'));
  assert.ok(nameHasWord('Mewtwo EX', 'ex'));
  assert.ok(!nameHasWord('Exeggutor', 'ex'));
  assert.ok(!nameHasWord('Mew', '  '));
});

test('one search: "clay" gives the illustrator who works in clay', () => {
  const names = [
    { id: '1', name: 'Radiant Gardevoir' },
    { id: '2', name: 'Mew' },
  ];
  const find = q => searchParts(q, themes, names);
  assert.deepEqual(
    find('clay').artists.map(a => a.part[1]),
    ['Yuka Morii'],
  );
  assert.deepEqual(find('tanaka').artists, [{ part: ['artist', 'Miki Tanaka'], count: 3, style: null }]);
  assert.deepEqual(
    find('radiant').themes.map(t => [...t.part, t.count]),
    [
      ['rarity', 'Radiant Rare', 1],
      ['word', 'Radiant', 1],
    ],
  );
  assert.deepEqual(find('m').artists, []);
});

test('the committed file is readable, and has everyone a style is written down for', () => {
  const file = readThemes(JSON.parse(readFileSync(new URL('../data/themes.json', import.meta.url), 'utf8')));
  for (const name of ['Yuka Morii', 'Asako Ito']) {
    assert.ok(styleOf(name));
    assert.ok(idsOfPart(file, ['artist', name]).size > 20, name);
  }
});
