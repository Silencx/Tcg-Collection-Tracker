// js/api/search-model.js: finding a card by name, number and set; and the files it reads
// (tools/lib/search-index.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES } from '../js/config.js';
import * as search from '../js/api/search-model.js';
import { countCards, formatSearch, searchBody, searchBodyJp } from '../tools/lib/search-index.mjs';

const { japaneseList, mirrorList, ownList, searchCards, speciesWords } = search;
const lang = code => LANGUAGES.find(l => l.code === code);
const names = {
  'sv03.5': '151',
  sv01: 'Scarlet & Violet',
  sv10: 'Destined Rivals',
  base1: 'Base Set',
  swshp: 'SWSH Promos',
  swsh12tg: 'Silver Tempest Trainer Gallery',
  hgss1: 'HeartGold',
};
const meta = {
  names: { en: names, de: { 'sv03.5': '151', sv01: 'Karmesin & Purpur' }, 'zh-Hant': { SV8: '超電突圍' } },
  dates: { 'sv03.5': '2023-09-22', sv01: '2023-03-31', sv10: '2025-05-30', base1: '1999-01-09' },
  counts: {
    'sv03.5': { official: 165, total: 207 },
    sv10: { official: 182, total: 244 },
    base1: { official: 102, total: 102 },
    swsh12tg: { official: 30, total: 30 },
  },
};
const file = sets => search.readSearchFile({ builtAt: 'x', sets });
const english = file({
  base1: [
    ['4', 'Charizard', [6]],
    ['58', 'Pikachu', [25]],
  ],
  sv01: [
    ['091', 'Flabébé', [669]],
    ['199', 'Spidops ex'],
  ],
  'sv03.5': [
    ['006', 'Charizard ex', [6]],
    ['025', 'Pikachu', [25]],
    ['150', 'Mewtwo', [150]],
    ['151', 'Mew ex', [151]],
    ['199', 'Charizard ex', [6]],
  ],
  sv10: [
    ['025', 'Pikachu ex', [25]],
    ['199', "Team Rocket's Weezing", [110]],
  ],
  swsh12tg: [['TG05', 'Gardevoir', [282]]],
  swshp: [['SWSH044', 'Charizard VMAX', [6]]],
  hgss1: [
    ['1', 'Ho-Oh', [250]],
    ['251', "Farfetch'd", [83]],
  ],
});
const german = file({ 'sv03.5': [['199', 'Glurak-ex', [6]]] });
const own = ownList(english, lang('en'), meta);
const ids = (q, list = own, aliases) => searchCards(list, q, aliases).cards.map(c => c.id);

test('name, number and set, in any order', () => {
  const same = ['charizard 199', '199 charizard', 'Charizard #199', '151 199 charizard', 'sv03.5-199', 'charizard 199/165', '199 / 165'];
  for (const q of same) assert.deepEqual(ids(q), ['sv03.5-199'], q);
  assert.deepEqual(ids('pikachu 25 151'), ['sv03.5-025']);
});

test('leading zeros, accents, case and punctuation do not matter', () => {
  assert.deepEqual(ids('CHARIZARD 006 151'), ['sv03.5-006']);
  assert.deepEqual(ids('SV3.5 6'), ['sv03.5-006']);
  assert.deepEqual(ids('flabebe'), ['sv01-091']);
  for (const q of ['ho-oh', 'hooh', 'Ho Oh']) assert.deepEqual(ids(q), ['hgss1-1'], q);
  assert.deepEqual(ids('farfetchd'), ['hgss1-251']);
});

test('numbers with letters: TG05, and 44 for SWSH044', () => {
  assert.deepEqual(ids('tg5'), ['swsh12tg-TG05']);
  assert.deepEqual(searchCards(own, 'TG05/TG30').loose, null);
  assert.deepEqual(ids('charizard 44'), ['swshp-SWSH044']);
});

test('a number is a whole number, and sv1 is not sv10', () => {
  assert.deepEqual(ids('25').sort(), ['sv03.5-025', 'sv10-025']);
  assert.deepEqual(ids('sv1'), ['sv01-091', 'sv01-199']);
});

test('the best fit first: the whole name, then the newest set', () => {
  assert.deepEqual(ids('pikachu'), ['sv03.5-025', 'base1-58', 'sv10-025']);
  assert.equal(ids('mew')[0], 'sv03.5-151');
  assert.equal(ids('151')[0], 'sv03.5-151', 'Mew is number 151 of the set 151');
  assert.equal(ids('151').length, 5);
});

test('every word has to fit', () => {
  for (const q of ['charizard 25', 'charizard xyzzy', '', '  ']) assert.deepEqual(ids(q), [], q);
});

test('a set size nobody has: the number still finds cards, and the answer says so', () => {
  const { cards, loose } = searchCards(own, '199/999');
  assert.equal(loose, '999');
  assert.equal(cards.length, 3);
  assert.equal(searchCards(own, '199/165').loose, null);
});

test('one letter is too short to search for', () => {
  for (const q of ['', ' ', 'a', '#']) assert.equal(search.enoughTyped(q), false, q);
  for (const q of ['ex', '7', '皮', 'a 4', '4/102']) assert.equal(search.enoughTyped(q), true, q);
});

test('a German card is found by its German and its English name', () => {
  const list = ownList(german, lang('de'), meta, english);
  for (const q of ['glurak 199', 'charizard 199', 'charizard 151']) assert.deepEqual(ids(q, list), ['sv03.5-199'], q);
  assert.deepEqual(list[0].langs, ['DE']);
});

test('Master sets and My binder: the English card stands for every language', () => {
  const list = mirrorList(english, [lang('en'), lang('de'), lang('ko')], new Map([['de', german]]), meta);
  const [card] = searchCards(list, 'glurak').cards;
  assert.equal(card.id, 'sv03.5-199');
  assert.deepEqual(card.langs, ['EN', 'DE'], 'no Korean set is an English one');
  assert.deepEqual(card.names, { DE: 'Glurak-ex' });
  assert.deepEqual(ids('purpur 199', list), ['sv01-199'], "the set's German name");
});

test('Pikachu is found in a Chinese list, and ピカチュウ in the Japanese one', () => {
  const aliases = speciesWords([{ name: 'Pikachu' }, { name: 'Mew' }], { TW: { Pikachu: '皮卡丘' }, JP: { Pikachu: 'ピカチュウ' } });
  const tw = ownList(file({ SV8: [['033', '皮卡丘ex', [25]]] }), lang('zh-Hant'), meta);
  assert.deepEqual(ids('pikachu', tw, aliases), ['SV8-033']);
  assert.deepEqual(ids('皮卡丘', tw), ['SV8-033']);
  const set = { key: 'pokemon-card-151', name: 'Pokemon Card 151', code: 'SV2a', date: '2023-06-16' };
  const jp = japaneseList(file({ 'pokemon-card-151': [['025/165', 'Pikachu']] }), [set]);
  for (const q of ['ピカチュウ', 'pikachu sv2a', '25/165', 'pikachu 25']) assert.equal(ids(q, jp, aliases).length, 1, q);
});

test('a Thai card is found by its English name', () => {
  const m = { names: { th: { SV8: 'x' } } };
  const list = ownList(file({ SV8: [['033', 'พิคาชู', [25]]] }), lang('th'), m, null, new Map([['Pikachu', 25]]));
  for (const q of ['pikachu', 'พิคาชู', 'pikachu 33']) assert.deepEqual(ids(q, list), ['SV8-033'], q);
});

test('a card from data/overrides.json is found, once', () => {
  const extra = [
    { lang: 'en', set: 'sv10', number: '300', name: 'Late Card' },
    { lang: 'en', set: 'sv10', number: '25', name: 'Pikachu ex' },
    { lang: 'de', set: 'sv10', number: '301', name: 'Andere' },
  ];
  assert.equal(search.withOverrides(english, extra, 'en').sets.get('sv10').length, 3);
  assert.equal(english.sets.get('sv10').length, 2, 'the file itself is left alone');
});

test('not a search file', () => {
  for (const bad of [null, {}, { sets: {} }, { builtAt: 'x', sets: null }]) assert.equal(search.readSearchFile(bad), null);
});

// ── tools/lib/search-index.mjs ────────────────────────────────────────────────

test('the index: each card once, sorted, without TCG Pocket and unnamed sets', () => {
  const m = { names: { en: { sv10: 'Destined Rivals', A1: 'Genetic Apex' } }, setSeries: { A1: 'tcgp' } };
  const rows = [
    ['sv10', '10', 'Pikachu ex', 'P', [25]],
    ['sv10', '2', 'Mew & Mewtwo', 'P', [150, 151], 0],
    ['sv10', '10', 'Pikachu ex', 'P', [25]],
    ['A1', '1', 'Bulbasaur', 'P', [1]],
    ['zz', '1', 'Nobody', 'P'],
  ];
  const body = searchBody('en', rows, [], m);
  const [two, ten] = body.sets.sv10;
  assert.deepEqual(Object.keys(body.sets), ['sv10']);
  assert.deepEqual(two, ['2', 'Mew & Mewtwo', [150, 151], 0]);
  assert.deepEqual(ten, ['10', 'Pikachu ex', [25]]);
  assert.equal(countCards(body), 2);
});

test('the index file reads back, with a line for each set', () => {
  const m = { names: { ko: { a: 'A', b: 'B' } } };
  const body = { ...searchBody('ko', [['a', '1', '가', 'P']], [['b', '1', 'B card', 'P', 'en']], m), builtAt: 'T' };
  assert.deepEqual(body.copied, { b: 'en' });
  const text = formatSearch(body);
  assert.deepEqual(JSON.parse(text), body);
  assert.equal(text.trimEnd().split('\n').length, 4);
});

test('the Japanese index: no sealed products, and a number key only where the number does not give it', () => {
  const row = (...r) => ['s', ...r.slice(0, 2), null, r[2]];
  const rows = [
    row('001/100', 'Seedot', '1'),
    row('001/100', 'Seedot', '1'),
    row('002/100', 'Nuzleaf', 'odd'),
    row('', 'Booster Box', 'box'),
  ];
  const [first, second, ...rest] = searchBodyJp(rows, null).sets.s;
  assert.deepEqual(first, ['001/100', 'Seedot']);
  assert.deepEqual(second, ['002/100', 'Nuzleaf', 'odd']);
  assert.deepEqual(rest, []);
});
