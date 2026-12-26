// The Chinese, Korean, Thai and Indonesian cards of a Pokémon: which Pokémon a card shows
// (tools/lib/asian-dex.mjs), and the lists Master sets and My binder get (js/api/asian-source.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asianDex } from '../tools/lib/asian-dex.mjs';
import { searchBody } from '../tools/lib/search-index.mjs';

const species = {
  species: [
    [25, 1, 'Pikachu'],
    [150, 1, 'Mewtwo'],
    [151, 1, 'Mew'],
  ],
  native: { TW: ['皮卡丘', '超夢', '夢幻'], KR: ['피카츄', '뮤츠', '뮤'], SC: ['皮卡丘', '超梦', '梦幻'] },
};
const card = (set, n, name, category = 'P') => [set, n, name, category];

test('a name is read as the longest Pokémon in it', () => {
  const ko = [card('A', '1', '뮤츠 V'), card('A', '2', '뮤 VMAX'), card('A', '3', '피카츄 & 뮤 GX'), card('A', '4', '볼', 'T')];
  const dex = asianDex({ ko }, species).get('ko');
  assert.deepEqual(
    [...dex],
    [
      ['A-1', [150]],
      ['A-2', [151]],
      ['A-3', [25, 151]],
    ],
  );
});

test('a Thai card takes the Pokémon of the same card elsewhere, and its name finds the others', () => {
  const dex = asianDex(
    {
      'zh-Hant': [card('S4', '001', '皮卡丘'), card('SV-P', '001', '超夢')],
      id: [card('S5', '001', 'Mewtwo V')],
      th: [card('S4', '001', 'พิคาชู'), card('S5', '001', 'มิวทู V'), card('S9', '7', 'มิวทู VSTAR'), card('SV-P', '001', 'พิคาชู ex')],
    },
    species,
  ).get('th');
  assert.deepEqual(dex.get('S4-001'), [25]);
  assert.deepEqual(dex.get('S5-001'), [150]);
  assert.deepEqual(dex.get('S9-7'), [150]);
  assert.deepEqual(dex.get('SV-P-001'), [25], 'promos are numbered per language');
});

test('the numbers go into the search file, not onto copied cards', () => {
  const body = searchBody(
    'th',
    [card('S4', '1', 'x')],
    [['S5', '1', 'y', 'P', 'ja']],
    { names: { th: { S4: 'a', S5: 'b' } } },
    new Map([
      ['S4-1', [25]],
      ['S5-1', [25]],
    ]),
  );
  assert.deepEqual(body.sets, { S4: [['1', 'x', [25]]], S5: [['1', 'y']] });
});

// The app's own files, read as the pages read them.
globalThis.fetch = async url => ({ ok: true, json: async () => JSON.parse(readFileSync(url, 'utf8')) });
const { asianArt, asianNames, getAsianCards, hasAsianCard } = await import('../js/api/asian-source.js');

test('only cards that the language lists itself', async () => {
  const { cards, failed } = await getAsianCards(['Seedot', 'Nuzleaf', 'Shiftry']);
  assert.deepEqual(failed, []);
  assert.ok(cards.length >= 17, `${cards.length} cards`);
  assert.ok(cards.some(c => c.id === 'TW_S4-001' && c.species === 'Seedot' && c.name === '橡實果'));
  const copied = JSON.parse(readFileSync(new URL('../data/search/id.json', import.meta.url), 'utf8')).copied;
  assert.ok(Object.keys(copied).length);
  assert.ok(!cards.some(c => c.badge === 'ID' && copied[c.setId]));
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
});

test('a card is known by its id, and a made-up one is not', async () => {
  assert.equal(await hasAsianCard('S4-001', 'TW', ['Seedot']), true);
  assert.equal(await hasAsianCard('S4-001', 'TW', ['Pikachu']), false);
  assert.equal(await hasAsianCard('ex2-48', 'TW', ['Nuzleaf']), false);
  const names = await asianNames(['TW_S4-001', 'KR_ex2-48', 'DE_sv05-003']);
  assert.deepEqual([...names.keys()], ['TW_S4-001']);
  assert.deepEqual(names.get('TW_S4-001').dexIds, [273]);
});

test('its own scan first, then the Japanese one, which no promo has', () => {
  const at = more => asianArt({ code: 'zh-Hant', serie: 'S', setId: 'S4', localId: '001', scan: true, ...more }, true).lo;
  assert.deepEqual(at(), ['https://assets.tcgdex.net/zh-tw/S/S4/001/low.webp', 'https://assets.tcgdex.net/ja/S/S4/001/low.webp']);
  assert.deepEqual(at({ scan: false }), ['https://assets.tcgdex.net/ja/S/S4/001/low.webp']);
  assert.deepEqual(at({ scan: false, setId: 'S-P' }), []);
});
