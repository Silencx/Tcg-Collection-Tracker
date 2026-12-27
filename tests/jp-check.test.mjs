// The Japanese list check (tools/lib/jp-check.mjs): matching TCGdex's sets to ours, reading
// Japanese names, and which cards become override rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SET_KEYS,
  EXTRA_SETS,
  jpSetFor,
  nameReader,
  compareJapanese,
  extraSets,
  formatExtra,
  jpOverrideRows,
} from '../tools/lib/jp-check.mjs';
import { formatOverrides } from '../tools/lib/overrides.mjs';
import { readOverrides, overrideJpRows } from '../js/api/overrides-model.js';
import { isStableJpId, jpCardId, readJpExtra } from '../js/api/jp-model.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const speciesJa = {
  Zorua: 'ゾロア',
  Wailord: 'ホエルオー',
  Alomomola: 'ママンボウ',
  Eevee: 'イーブイ',
  Mew: 'ミュウ',
  Mewtwo: 'ミュウツー',
  Comfey: 'キュワワー',
  Lucario: 'ルカリオ',
};
const catalog = Object.keys(speciesJa).map((name, i) => ({ name, dex: i + 1 }));

test('a TCGdex set is ours by code, or by the table when they share none', () => {
  const sets = [
    { key: 'cyber-judge', code: 'SV5M' },
    { key: 'sv-p-promos', code: 'SVP' },
    { key: 'rocket-gang', code: '23724' },
    { key: 'one', code: 'SI' },
    { key: 'two', code: 'SI' },
    { key: 'plus', code: 'SM1+' },
  ];
  const found = id => jpSetFor(id, sets)?.key ?? null;
  assert.deepEqual(
    ['SV5M', 'SV-P', 'PMCG4', 'SI', 'SM1', 'MC'].map(found),
    ['cyber-judge', 'sv-p-promos', 'rocket-gang', null, null, null],
    'a code two sets share, or none has, matches nothing',
  );
});

test('every set the table names is in the published list', () => {
  const keys = new Set(JSON.parse(readFileSync(resolve(ROOT, 'data/jp-cat/sets.json'), 'utf8')).sets.map(s => s.key));
  assert.deepEqual(
    Object.values(SET_KEYS).filter(k => !keys.has(k)),
    [],
  );
});

test('a Japanese name is the one our list gives it, or built from the species; never guessed', () => {
  const en = nameReader(
    [
      ['Nのゾロア', "N's Zorua"],
      ['Nのゾロア', "N's Zorua"],
      ['Nのゾロア', 'Eevee'],
      ['ふしぎなアメ', 'Rare Candy'],
      ['割れた', 'Eevee'],
      ['割れた', 'Mew'],
    ],
    speciesJa,
  );
  assert.equal(en('Nのゾロア'), "N's Zorua", 'most votes');
  assert.equal(en('ふしぎなアメ'), 'Rare Candy');
  assert.equal(en('割れた'), null, 'a tie says nothing');
  assert.equal(en('ミュウツーex'), 'Mewtwo ex');
  assert.equal(en('メガルカリオex'), 'Mega Lucario ex');
  assert.equal(en('Nのイーブイ'), "N's Eevee", 'an owner learned from another card');
  assert.equal(en('リーリエのキュワワー'), null, 'an owner never seen');
  assert.equal(en('スカイフィールド'), null);
  assert.equal(en('メガルカリオYex'), 'Mega Lucario Y ex');
  assert.equal(en('ヒスイ ゾロア'), 'Hisuian Zorua');
  assert.equal(en('アオキのイーブイ'), "Larry's Eevee", 'an owner from the table');
});

const sets = [
  { key: 'promos', code: 'S-P', name: 'Promos' },
  { key: 'moon', code: 'SM2L', name: 'Moon' },
  { key: 'rocket-gang', code: '1', name: 'Rocket Gang' },
];
const rows = [
  ['promos', '001/S-P', 'Eevee', null, '1'],
  ['promos', '002/S-P', 'Mew', 'Jumbo', '2--jumbo'],
  ['promos', '003/S-P', 'Mewtwo', null, '3'],
  ['moon', '011/050', 'Alomomola', null, '11'],
  ['moon', '011/050', 'Wailord', null, '11-2'],
  ['moon', '013/050', 'Eevee', null, '13'],
  ['rocket-gang', '', 'Mew', null, 'n-mew'],
];
const card = (set, localId, name) => ({ id: `${set}-${localId}`, localId, name });
const cards = [
  card('S-P', '001', 'イーブイ'),
  card('S-P', '002', 'ミュウ'),
  card('S-P', '003', 'ミュウ'),
  card('S-P', '004', 'ミュウツーex'),
  card('S-P', '005', 'スカイフィールド'),
  card('S-P', '006', 'だれかのゾロア'),
  card('SM2L', '011', 'ホエルオー'),
  card('SM2L', '012', 'ママンボウ'),
  card('SM2L', '013', 'イーブイ'),
  card('PMCG4', '001', 'ゾロア'),
  card('MC', '001', 'ミュウ'),
];

test('only a Pokémon card we do not have becomes a row', () => {
  const res = compareJapanese({ cards, sets, rows, catalog, speciesJa });
  assert.deepEqual(res.unmatched, [{ id: 'MC', cards: 1 }]);
  const [promos, moon, rocket] = res.sets;
  assert.deepEqual(
    promos.pokemon.map(c => [c.number, c.name, c.dexId]),
    [['004/S-P', 'Mewtwo ex', [6]]],
    'number 2 is listed, only as a Jumbo print',
  );
  assert.deepEqual(
    promos.other.map(c => c.number),
    ['005/S-P'],
    'a Trainer shows nowhere',
  );
  assert.deepEqual(
    promos.unnamed.map(c => c.ja),
    ['だれかのゾロア'],
  );
  assert.deepEqual(promos.differ, [{ number: '003', theirs: 'Mew', ours: 'Mewtwo' }]);
  assert.deepEqual([moon.pokemon, moon.misfiled.map(c => c.name)], [[], ['Alomomola']], 'our list has it under 11, next to the real 11');
  assert.deepEqual([rocket.numbered, rocket.pokemon], [false, []], 'no numbers of ours to compare');
});

test('the rows are valid overrides and show for their Pokémon', () => {
  const list = jpOverrideRows(compareJapanese({ cards, sets, rows, catalog, speciesJa }), 7);
  const read = readOverrides(JSON.parse(formatOverrides(list)));
  assert.deepEqual(read, [
    {
      lang: 'ja',
      set: 'promos',
      number: '004/S-P',
      name: 'Mewtwo ex',
      dexId: [6],
      source: 'https://api.tcgdex.net/v2/ja/cards/S-P-004',
      issue: 7,
    },
  ]);
  const shown = overrideJpRows(read, ['Mewtwo'], new Map(sets.map(s => [s.key, s])), { dexByName: new Map([['Mewtwo', 6]]) });
  assert.deepEqual(
    shown.map(r => r.id),
    ['JP_promos_4'],
  );
});

test('a set PokéWallet does not list becomes data/jp-extra.json, Pokémon cards only', () => {
  const mc = [
    card('MC', '743', 'ミュウツーex'),
    card('MC', '002', 'スカイフィールド'),
    card('MC', '001', 'ミュウ'),
    card('MC', '003', 'だれかのゾロア'),
    card('MC', 'GRA', '基本草エネルギー'),
  ];
  const { file, unnamed, other } = extraSets(mc, nameReader([], speciesJa), { catalog, speciesJa });
  const { key } = EXTRA_SETS.MC;
  assert.deepEqual(file.rows, [
    [key, '001/742', 'Mew', null, '1'],
    [key, '743/742', 'Mewtwo ex', null, '743'],
  ]);
  assert.deepEqual([file.sets[0].cards, file.sets[0].era, file.sets[0].limitless], [5, 'me', 'MC']);
  assert.deepEqual([unnamed.map(c => c.number), other.map(c => c.number)], [['003'], ['002', 'GRA']]);
  assert.deepEqual(JSON.parse(formatExtra(file)), file);
  assert.deepEqual(readJpExtra(file).rows, file.rows, 'the app reads every row');
});

test('the committed data/jp-extra.json is read whole, has stable ids and repeats no set of ours', () => {
  const text = readFileSync(resolve(ROOT, 'data/jp-extra.json'), 'utf8').replace(/\r\n/g, '\n');
  const json = JSON.parse(text),
    read = readJpExtra(json);
  assert.equal(text, formatExtra(json), 'written by tools/jp-check.mjs or tools/jp-limitless.mjs');
  assert.deepEqual([read.sets.length, read.rows.length], [json.sets.length, json.rows.length]);
  const ids = read.rows.map(r => jpCardId(r[0], r[4]));
  assert.ok(ids.every(isStableJpId));
  assert.equal(new Set(ids).size, ids.length);
});
