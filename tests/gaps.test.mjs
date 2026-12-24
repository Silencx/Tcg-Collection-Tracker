// The gap audit (tools/lib/gaps.mjs): what the committed snapshot lacks, and the ranking
// that decides which source to add next. Pure; no file or network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  catalogueSets,
  numbersByLang,
  setCounts,
  languageSummary,
  FILED_ELSEWHERE,
  matchPtcgSets,
  ptcgBySet,
  ptcgImagesFor,
  englishSetRows,
  scanGaps,
  jpImageGaps,
  printGaps,
  printKindOf,
  patternPrintGaps,
  rankGaps,
  ranges,
  table,
} from '../tools/lib/gaps.mjs';
import { loose } from '../tools/lib/tcgcsv.mjs';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));

test('a card filed in two shards counts once, and a trailing 0 means no scan', () => {
  const cat = catalogueSets([
    ['sm1', '001', 'Rowlet', 'P', [722]],
    ['sm1', '1', 'Rowlet', 'P', [722]], // the same card from another shard
    ['sm1', '2', 'Dartrix', 'P', [723], 0],
    ['sm1', 'SM01', 'Promo', 'P'],
  ]);
  assert.deepEqual([...cat.get('sm1').keys()], ['1', '2', 'SM1']);
  assert.equal(cat.get('sm1').get('1').scan, true);
  assert.equal(cat.get('sm1').get('2').scan, false);
});

test('a set with no catalogue cards reads as an empty list; a language with no catalogue as unread', () => {
  const names = { en: { a: 'A', b: 'B' }, de: { a: 'A' } };
  const cats = new Map([['en', catalogueSets([['a', '1', 'x', 'P']])]]);
  const out = numbersByLang(names, cats, [
    { lang: 'en', set: 'b', number: '7' },
    { lang: 'en', set: 'a', number: '001' },
  ]);
  assert.deepEqual(out.en.a, ['1']); // "001" is card 1, already listed
  assert.deepEqual(out.en.b, ['7']); // a hand-added card fills an empty set
  assert.equal(out.de, undefined);
});

test('the language summary splits sets with holes, sets with no list and sets filed elsewhere', () => {
  const sets = {
    names: { en: { full: 'Full', holey: 'Holey', empty: 'Empty', jumbo: 'Jumbo', nocount: 'No count' } },
    counts: {
      full: { official: 3, total: 4 },
      holey: { official: 5, total: 5 },
      empty: { official: 9, total: 9 },
      jumbo: { official: 160, total: 160 },
    },
  };
  const numbers = { en: { full: range(1, 4), holey: ['1', '2', '5'], empty: [], jumbo: [], nocount: ['1'] } };
  const [en] = languageSummary(setCounts(sets, numbers));
  assert.equal(en.sets, 5);
  assert.equal(en.withList, 3); // full, holey and the uncounted one
  assert.equal(en.holes, 2); // holey: 3 and 4
  assert.equal(en.holeSets, 1);
  assert.equal(en.noList, 1);
  assert.equal(en.noListCards, 9);
  assert.equal(en.elsewhere, 1); // jumbo is a print, not a missing set
  assert.equal(en.unchecked, 1);
  assert.equal(en.listed, 4 + 3 + 1);
  assert.ok(FILED_ELSEWHERE.rc);
});

test('a language that lists fewer cards than another language counts them as short', () => {
  const sets = { names: { en: { s: 'S' }, de: { s: 'S' } }, counts: { s: { official: 3, total: 3 } } };
  const r = setCounts(sets, { en: { s: range(1, 5) }, de: { s: range(1, 3) } });
  const de = languageSummary(r).find(l => l.lang === 'de');
  assert.equal(de.holes, 0);
  assert.equal(de.short, 2); // English lists 5
});

test('Japanese sets are counted from data/jp-cat/, overrides included', () => {
  const jpSets = [{ key: 'tiny', name: 'Tiny' }];
  const jpRows = [
    ['tiny', '001/003', 'A', null, '1'],
    ['tiny', '002/003', 'B', null, '2'],
  ];
  const r = setCounts({ names: {} }, {}, { jpSets, jpRows, overrides: [{ lang: 'ja', set: 'tiny', number: '003/003', name: 'C' }] });
  assert.equal(languageSummary(r).find(l => l.lang === 'ja').holes, 0);
  const without = setCounts({ names: {} }, {}, { jpSets, jpRows });
  assert.equal(languageSummary(without).find(l => l.lang === 'ja').holes, 1);
});

test("pokemon-tcg-data's sets match ours by id, then name, then date", () => {
  const sets = {
    names: { en: { base1: 'Base Set', sm115: 'Hidden Fates', A1: 'Genetic Apex', x1: 'Twin', x2: 'Twin' } },
    dates: { sm115: '2019-08-23', x1: '2020-01-01', x2: '2020-02-02' },
    setSeries: { A1: 'tcgp' },
  };
  const m = matchPtcgSets(
    [
      { id: 'base1', name: 'Base', releaseDate: '1999/01/09' },
      { id: 'sm115', name: 'Hidden Fates', releaseDate: '2019/08/23' },
      { id: 'sma', name: 'Hidden Fates Shiny Vault', releaseDate: '2019/08/23' },
      { id: 'tw', name: 'Twin', releaseDate: '2020/02/02' },
      { id: 'zz', name: 'Nothing like it', releaseDate: '2001/01/01' },
    ],
    sets,
    loose,
  );
  assert.equal(m.get('base1'), 'base1');
  assert.equal(m.get('sm115'), 'sm115');
  assert.equal(m.get('sma'), 'sm115'); // the Shiny Vault is one set with Hidden Fates
  assert.equal(m.get('tw'), 'x2'); // two sets by that name; the date decides
  assert.equal(m.get('zz'), null);
});

test("pokemon-tcg-data's counts are summed per set of ours, and its images are matched by number", () => {
  const match = new Map([
    ['sm115', 'sm115'],
    ['sma', 'sm115'],
  ]);
  const by = ptcgBySet(
    [
      { id: 'sm115', printedTotal: 68, total: 69 },
      { id: 'sma', printedTotal: 94, total: 94 },
    ],
    new Map([
      ['sm115', [{ number: '1', images: { small: 'x' } }]],
      ['sma', [{ number: 'SV01', images: { small: 'y' } }, { number: 'SV02' }]],
    ]),
    match,
  );
  const s = by.get('sm115');
  assert.deepEqual([s.printed, s.total], [162, 163]);
  assert.deepEqual([...s.numbers].sort(), ['1', 'SV1', 'SV2']);
  const ours = catalogueSets([
    ['sm115', 'SV01', 'a', 'P', null, 0],
    ['sm115', 'SV02', 'b', 'P', null, 0],
    ['sm115', '1', 'c', 'P'],
  ]);
  assert.equal(ptcgImagesFor(ours, by), 1); // SV02 has no image there, card 1 has a scan here
});

test('the English set rows say which holes a second list fills', () => {
  const sets = { names: { en: { s: 'S' } }, counts: { s: { official: 4, total: 4 } } };
  const ours = catalogueSets([
    ['s', '1', 'a', 'P'],
    ['s', '2', 'b', 'P'],
  ]);
  const counts = setCounts(sets, numbersByLang(sets.names, new Map([['en', ours]])));
  const gaps = new Map(counts.result.gaps.map(g => [g.set, g]));
  const ptcg = new Map([['s', { printed: 4, total: 5, numbers: new Set(['1', '2', '3', '5']) }]]);
  const [row] = englishSetRows(counts.entries, gaps, ours, { ptcg, tcgplayerOnly: new Map([['s', ['4']]]) });
  assert.deepEqual(row.missingNumbers, [3, 4]);
  assert.deepEqual(row.ptcgOnly, ['3', '5']);
  assert.equal(row.holesFilledByPtcg, 1);
  assert.deepEqual([row.ptcgPrinted, row.ptcgTotal], [4, 5]);
  assert.deepEqual(row.tcgplayerOnly, ['4']);
});

test('scans are counted per set, the worst first', () => {
  const s = scanGaps(
    catalogueSets([
      ['a', '1', 'x', 'P', null, 0],
      ['b', '1', 'x', 'P', null, 0],
      ['b', '2', 'x', 'P', null, 0],
      ['b', '3', 'x', 'P'],
    ]),
  );
  assert.deepEqual([s.cards, s.noScan], [4, 3]);
  assert.deepEqual(
    s.sets.map(x => [x.set, x.noScan, x.cards]),
    [
      ['b', 2, 3],
      ['a', 1, 1],
    ],
  );
  const h = scanGaps(
    catalogueSets([
      ['a', '1', 'x', 'P', null, 0],
      ['b', '1', 'x', 'P', null, 0],
    ]),
    (set, number) => set === 'b' && number === '1',
  );
  assert.deepEqual([h.noScan, h.sets.map(x => x.set)], [1, ['a']], 'one we host is no gap');
});

test('a Japanese card has a hosted scan, a Limitless address, or neither', () => {
  const r = jpImageGaps(
    [
      { key: 'a', limitless: 'SV1' },
      { key: 'b', limitless: null },
    ],
    [
      ['a', '1/9', 'x', null, '1'],
      ['a', '2/9', 'x', null, '2'],
      ['b', '1/9', 'x', null, '1'],
      ['b', '2/9', 'x', null, '2'],
      ['b', '2/9', 'x', 'holo', '2--holo'],
    ],
    new Set(['jp/a/1', 'jp/b/1']),
  );
  assert.deepEqual([r.cards, r.local, r.viaLimitless, r.none], [4, 2, 1, 1]);
  assert.deepEqual(r.sets, [{ set: 'b', noScan: 1 }]);
});

test('print data: missing, unread, and the BW/XY/SM reverse holo inferred from rarity', () => {
  const cat = catalogueSets([
    ['bw1', '1', 'Snivy', 'P'],
    ['bw1', '2', 'Servine', 'P'],
    ['bw1', '3', 'Serperior', 'P'],
    ['sv1', '1', 'Sprigatito', 'P'],
  ]);
  const gql = new Map([
    [
      'bw1-1',
      { id: 'bw1-1', localId: '1', name: 'Snivy', rarity: 'Common', category: 'Pokemon', set: { id: 'bw1' }, variants: { normal: true } },
    ],
    ['bw1-2', { id: 'bw1-2', localId: '2', name: 'Servine', rarity: 'Common', category: 'Pokemon', set: { id: 'bw1' }, variants: {} }],
    [
      'sv1-1',
      {
        id: 'sv1-1',
        localId: '1',
        name: 'Sprigatito',
        rarity: 'Common',
        category: 'Pokemon',
        set: { id: 'sv1' },
        variants: { normal: true, reverse: true },
        variants_detailed: [{ type: 'reverse', foil: 'pokeball' }],
      },
    ],
  ]);
  const p = printGaps(cat, gql);
  assert.equal(p.cards, 4);
  assert.deepEqual(p.none, ['bw1-2']);
  assert.deepEqual(p.unread, ['bw1-3']);
  assert.deepEqual([...p.inferred], [['bw1', 1]]);
  assert.equal(p.special, 1);
});

test("TCGplayer's word for a print is read from the product name's last brackets", () => {
  assert.equal(printKindOf('Budew (Poke Ball Pattern)').kind, 'pokeball');
  assert.equal(printKindOf('Budew (Master Ball Pattern)').kind, 'masterball');
  assert.equal(printKindOf('Eevee (Energy Symbol Pattern)').kind, 'energy');
  assert.equal(printKindOf('Pikachu (Cosmos Holo)').kind, 'cosmos');
  assert.equal(printKindOf('Snivy (Cracked Ice Holo)').kind, 'cracked-ice');
  assert.equal(printKindOf('Mew (Reverse Holo)').kind, 'reverse');
  for (const name of [
    'Pikachu',
    'Lombre (#6)',
    'Charizard (Full Art)',
    'Snorlax (Prerelease)',
    'Mew ex - 205/165 (151 Metal Card)',
    'Ball Guy (Delta Species)',
  ]) {
    assert.equal(printKindOf(name), null, name);
  }
});

test('a pattern print counts against TCGdex only when it traces to our card by set, number and name', () => {
  const ours = catalogueSets([
    ['sv08.5', '001', 'Exeggcute', 'P'],
    ['sv08.5', '002', 'Exeggutor', 'P'],
  ]);
  const gql = new Map([
    ['sv08.5-001', { variants_detailed: [{ type: 'reverse', foil: 'pokeball' }] }],
    ['sv08.5-002', { variants_detailed: [{ type: 'reverse' }] }],
  ]);
  const num = n => [{ name: 'Number', value: n }];
  const groups = [
    {
      name: 'SV: Prismatic Evolutions',
      products: [
        { name: 'Exeggcute', extendedData: num('001/131') },
        { name: 'Exeggcute (Poke Ball Pattern)', extendedData: num('001/131') },
        { name: 'Exeggutor (Poke Ball Pattern)', extendedData: num('002/131') },
        { name: 'Pinsir (Poke Ball Pattern)', extendedData: num('002/131') }, // number of ours, name not
        { name: 'Budew (Poke Ball Pattern)', extendedData: num('099/131') }, // no such card of ours
        { name: 'Budew (Poke Ball Pattern)' }, // no number at all
      ],
    },
    { name: 'Some product line', products: [{ name: 'X (Poke Ball Pattern)', extendedData: num('1') }] },
  ];
  const r = patternPrintGaps(groups, g => (g.name.startsWith('SV') ? 'sv08.5' : null), ours, gql);
  assert.equal(r.untraced, 2);
  assert.equal(r.bySet.length, 1);
  assert.deepEqual(
    { ...r.bySet[0] },
    { set: 'sv08.5', kind: 'pokeball', label: 'Poké Ball pattern', tcgplayer: 2, tcgdex: 1, missing: ['sv08.5-002'] },
  );
});

test('gaps rank largest first, ties in the order given, empty ones dropped', () => {
  const r = rankGaps([{ what: 'a', count: 5 }, { what: 'b', count: 0 }, { what: 'c', count: 9 }, { what: 'd', count: 5 }, null]);
  assert.deepEqual(
    r.map(x => x.what),
    ['c', 'a', 'd'],
  );
});

test('markdown helpers: number ranges, and right-aligned columns', () => {
  assert.equal(ranges([7, 1, 2, 3, 9, 10]), '1-3, 7, 9-10');
  assert.equal(ranges([1, 3, 5, 7], 2), '1, 3, … (2 more)');
  assert.deepEqual(table(['Set', '>Cards'], [['a|b', 3]]), ['| Set | Cards |', '|---|---:|', '| a\\|b | 3 |']);
});
