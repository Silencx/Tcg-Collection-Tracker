// Card lists copied into the sets a language names without a card (tools/lib/copied.mjs),
// and how the app and the reports treat them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { COPY_FROM, copiedRows, nameIn, rowsBySet } from '../tools/lib/copied.mjs';
import { findGaps, summaryLines } from '../tools/lib/coverage.mjs';
import { languageSummary } from '../tools/lib/gaps.mjs';
import { readCatalogIndex, readCatalogShard, catalogSetCards, rowVia, rowHasScan } from '../js/api/catalog-model.js';
import { buildSetList, copiedNote } from '../js/ui/setmode-model.js';

const readJson = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));

const SETS = {
  names: {
    en: {
      base3: 'Fossil',
      base1: 'Base Set',
      basep: 'Wizards Black Star Promos',
      A1: 'Genetic Apex',
      rc: 'Radiant Collection',
      zz: 'Nowhere',
    },
    it: { base3: 'Fossil', base1: 'Set Base', basep: 'Promo', A1: 'Geni Supremi', rc: 'Collezione', zz: 'Nessuno' },
    ko: { SV5M: '사이버저지', 'S-P': '프로모' },
  },
  counts: { base3: { official: 62 }, SV5M: { official: 71 } },
  lang: { ko: { counts: { SV5M: { official: 2 } } } },
  setSeries: { A1: 'tcgp' },
};
const EN = [
  ['base1', '4', 'Charizard', 'P', [6]],
  ['base3', '10', 'Moltres', 'P', [146]],
  ['base3', '2', 'Articuno', 'P', [144]],
  ['base3', '2', 'Articuno', 'P', [144]],
  ['basep', '1', 'Pikachu', 'P', [25]],
  ['A1', '1', 'Bulbasaur', 'P', [1]],
  ['rc', 'RC1', 'Snivy', 'P', [495]],
];
const JA = [
  ['SV5M', '001', 'タマタマ', null, 0],
  ['SV5M', '002', 'キョウのビードル', null],
  ['SV5M', '003', 'ピカチュウex', null],
  ['SV5M', 'P1', 'ピカチュウ', null],
  ['S-P', '001', 'ピカチュウ', null],
];

test('an empty set gets the English list, sorted, once per card, marked and without a scan', () => {
  const { rows, sets, without } = copiedRows('it', ['base1'], EN, SETS);
  assert.deepEqual(rows, [
    ['base3', '2', 'Articuno', 'P', 0, 'en'],
    ['base3', '10', 'Moltres', 'P', 0, 'en'],
  ]);
  assert.deepEqual(sets, ['base3'], 'not a set with its own list, a promo, Pocket, or one filed elsewhere');
  assert.deepEqual(without, ['zz']);
  assert.ok(rows.every(r => rowVia(r) === 'en' && !rowHasScan(r)));
});

test("an Asian set gets only the main run, up to that language's own printed size", () => {
  const { rows } = copiedRows('ko', [], JA, SETS);
  assert.deepEqual(
    rows.map(r => [r[0], r[1], r[5]]),
    [
      ['SV5M', '001', 'ja'],
      ['SV5M', '002', 'ja'],
    ],
  );
});

test('a language with no source, or whose own list has the set, copies nothing', () => {
  assert.equal(copiedRows('zh-Hant', [], JA, SETS).rows.length, 0);
  assert.equal(copiedRows('ko', ['SV5M'], JA, SETS).rows.length, 0);
});

test('a name is translated only when the whole name is known', () => {
  const species = {
    species: [
      [25, 1, 'Pikachu'],
      [59, 1, 'Arcanine'],
      [102, 1, 'Exeggcute'],
      [772, 7, 'Type: Null'],
    ],
    native: {
      JP: ['ピカチュウ', 'ウインディ', 'タマタマ', 'タイプ：ヌル'],
      KR: ['피카츄', '윈디', '아라리', null],
      DE: [null, 'Arkani', 'Owei', 'Typ:Null'],
      IT: [null, null, null, 'Tipo Zero'],
    },
  };
  const de = nameIn(species, 'de', 'DE'),
    it = nameIn(species, 'it', 'IT');
  assert.equal(de(['s', '1', 'Arcanine ex', 'P', [59]]), 'Arkani-ex');
  assert.equal(de(['s', '1', 'Arcanine GX', 'P', [59]]), 'Arkani GX');
  assert.equal(de(['s', '1', "Blaine's Arcanine", 'P', [59]]), "Blaine's Arcanine", 'never half a translation');
  assert.equal(de(['s', '1', 'Pikachu ex', 'P', [25]]), 'Pikachu ex', 'the same name keeps the source spelling');
  assert.equal(de(['s', '1', 'Potion', 'T']), 'Potion');
  assert.equal(it(['s', '1', 'Type: Null', 'P', [772]]), 'Tipo Zero');
  const ko = nameIn(species, 'ko', 'KR'),
    id = nameIn(species, 'id', 'ID'),
    th = nameIn(species, 'th', 'TH');
  assert.equal(ko(['s', '1', 'ピカチュウex']), '피카츄 ex');
  assert.equal(ko(['s', '1', 'キョウのビードル']), 'キョウのビードル');
  assert.equal(ko(['s', '1', 'タイプ：ヌル']), 'タイプ：ヌル', 'no Korean name known');
  assert.equal(id(['s', '1', 'タマタマ']), 'Exeggcute', 'Indonesian cards print the English names');
  assert.equal(th(['s', '1', 'タマタマ']), 'タマタマ', 'no Thai names are known');
});

test("ids of copied cards are the language's own card ids, and the image is null", () => {
  const { rows } = copiedRows('it', ['base1'], EN, SETS);
  const cards = catalogSetCards([rows], 'base3', { code: 'it' });
  assert.deepEqual(
    cards.map(c => [c.id, c.image, c.via]),
    [
      ['base3-2', null, 'en'],
      ['base3-10', null, 'en'],
    ],
  );
});

test('the picker opens a copied set and still greys out an empty one', () => {
  const meta = { names: { it: { base3: 'Fossil', wp: 'W', base1: 'Set Base' } }, lang: { it: { noCards: ['base3', 'wp'] } } };
  const by = opts => Object.fromEntries(buildSetList(meta, { lang: 'it', ...opts }).map(r => [r.id, [r.empty, !!r.copied]]));
  assert.deepEqual(by({ copied: { it: ['base3', 'base1'] } }), { base3: [false, true], wp: [true, false], base1: [false, false] });
  assert.deepEqual(by({}), { base3: [true, false], wp: [true, false], base1: [false, false] }, 'without the catalogue: as before');
});

test('Set mode says where a copied list came from, and nothing about an own one', () => {
  assert.equal(copiedNote([{ id: 'a' }], 'Italian'), null);
  assert.match(copiedNote([{ via: 'en' }], 'Italian').set, /no Italian card list .* copied from the English set/);
  assert.doesNotMatch(copiedNote([{ via: 'en' }], 'Italian').set, /secret rares/);
  assert.match(copiedNote([{ via: 'ja' }], 'Korean').set, /Japanese set.*without secret rares/);
});

test('reports count a copied set apart, but only while the language has no list of its own', () => {
  const entries = [
    { lang: 'it', set: 'base3', count: { official: 62 }, numbers: [] },
    { lang: 'it', set: 'wp', count: { official: 7 }, numbers: [] },
    { lang: 'it', set: 'base1', count: { official: 2 }, numbers: ['1'] },
  ];
  const result = findGaps(entries, { copied: { it: ['base3', 'base1'] } });
  assert.deepEqual(
    result.copied.map(c => c.set),
    ['base3'],
  );
  assert.deepEqual(
    result.gaps.map(g => g.set),
    ['base1', 'wp'],
  );
  assert.match(summaryLines(result).join('\n'), /1 more set\(s\) have no list of their own/);
  const [it] = languageSummary({ entries, result });
  assert.deepEqual([it.copied, it.noList, it.withList], [1, 1, 1]);
});

test('the committed copies are readable, marked, and only in sets with no own list', () => {
  const idx = readCatalogIndex(readJson('data/cat/index.json'));
  for (const code of Object.keys(COPY_FROM)) {
    const file = `data/cat/${code}/copied.json`;
    const copied = idx.langs[code].copied;
    if (!copied) {
      assert.equal(existsSync(new URL(`../${file}`, import.meta.url)), false, file);
      continue;
    }
    const rows = readCatalogShard(readJson(file));
    assert.deepEqual([...rowsBySet(rows).keys()].sort(), [...copied].sort(), code);
    assert.ok(
      rows.every(r => rowVia(r) === COPY_FROM[code]),
      code,
    );
    const own = new Set(idx.langs[code].shards.flatMap(l => readCatalogShard(readJson(`data/cat/${code}/cards-${l}.json`)).map(r => r[0])));
    assert.deepEqual(
      copied.filter(id => own.has(id)),
      [],
      code,
    );
  }
});
