import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  setSize,
  setTally,
  setDisplayName,
  buildSetList,
  matchesSetQuery,
  groupSetsBySeries,
  sortSetRows,
  pickerLanguages,
  isDigitalOnly,
  dateFor,
  countFor,
  belongsToSet,
  galleryOf,
  shownSet,
  startedSets,
  sumTallies,
} from '../js/ui/setmode-model.js';
import { SETTARGETSTORE, SETCHKSTORE, SETPICKERSTORE, CHKSTORE, TMSSTORE } from '../js/config.js';
import { overrideSetCards, mergeSetCards } from '../js/api/overrides-model.js';
import { readCardCount } from '../js/api/providers/tcgdex.js';

// ── progress ──────────────────────────────────────────────────────────────────
const ticksOf = (setId, from, to, badge = 'EN') =>
  Array.from({ length: to - from + 1 }, (_, i) => `${badge}_${setId}-${String(from + i).padStart(3, '0')}`);
const listOf = n => Array.from({ length: n }, (_, i) => String(i + 1).padStart(3, '0'));

test('the size of a set is every card, secret cards included', () => {
  assert.equal(setSize({ official: 165, total: 207 }), 207);
  assert.equal(setSize({ official: 62 }), 62);
  assert.equal(setSize({ official: 5, total: 3 }), 5, 'a total below the printed size is wrong');
  assert.equal(setSize({ official: 149, total: 172 }, 1), 173, 'and the cards data/overrides.json adds');
  for (const none of [null, undefined, {}, { official: 0, total: 0 }]) assert.equal(setSize(none, 2), null);
});

test('the 165 main cards of 151 are 165 of 207, not a complete set', () => {
  const main = setTally(new Set(ticksOf('sv03.5', 1, 165)), 'sv03.5', 'EN', 207, listOf(207));
  assert.deepEqual(main, { cards: 165, total: 207, pct: 80 });
  assert.deepEqual(setTally(ticksOf('sv03.5', 1, 165), 'sv03.5', 'EN', 207), main, 'the set list says the same');
  assert.equal(setTally(ticksOf('sv03.5', 1, 207), 'sv03.5', 'EN', 207, listOf(207)).pct, 100);
});

test('one missing card is never rounded up to 100%', () => {
  assert.equal(setTally(ticksOf('big', 1, 299), 'big', 'EN', 300).pct, 99);
});

test('a count that is missing or out of date gives way to a longer card list', () => {
  const ticks = ticksOf('new', 1, 100);
  assert.deepEqual(setTally(ticks, 'new', 'EN', 100, listOf(120)), { cards: 100, total: 120, pct: 83 });
  assert.deepEqual(setTally(ticks, 'new', 'EN', null, listOf(120)), { cards: 100, total: 120, pct: 83 });
  // A list shorter than the count is a gap in the source: the set has those cards.
  assert.deepEqual(setTally(ticks, 'new', 'EN', 102, listOf(100)), { cards: 100, total: 102, pct: 98 });
});

test('a ticked card the list no longer has does not stand in for a missing one', () => {
  const ticks = ['EN_x-1', 'EN_x-2', 'EN_x-old'];
  assert.deepEqual(setTally(ticks, 'x', 'EN', 3, ['1', '2', '3']), { cards: 3, total: 4, pct: 75 });
  assert.equal(setTally([...ticks, 'EN_x-3'], 'x', 'EN', 3, ['1', '2', '3']).pct, 100);
});

test('without a size or a card list there is a number of cards, no percentage', () => {
  const t = setTally(['EN_odd-1', 'EN_odd-A2'], 'odd', 'EN', null);
  assert.deepEqual(t, { cards: 2, total: null, pct: null });
  assert.equal(setTally([], 'odd', 'EN', null, []).pct, null, 'a list still loading is no list');
});

// Every published card list, with the cards data/overrides.json adds: with any one card
// missing, neither the open set nor the set list may read 100%.
test('no published set reads complete with a card missing', () => {
  const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const read = p => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
  const meta = read('data/sets.json');
  const { overrides } = read('data/overrides.json');
  let sets = 0,
    added = 0;
  for (const lang of readdirSync(resolve(ROOT, 'data/cat')).filter(d => !d.includes('.'))) {
    const lists = new Map();
    for (const f of readdirSync(resolve(ROOT, 'data/cat', lang)).filter(f => f.startsWith('cards-')))
      for (const [setId, localId] of read(`data/cat/${lang}/${f}`).rows)
        (lists.get(setId) || lists.set(setId, new Map()).get(setId)).set(localId, { id: `${setId}-${localId}`, localId });
    for (const [setId, cards] of lists) {
      const extra = overrideSetCards(overrides, setId, lang);
      const listed = mergeSetCards([...cards.values()], extra).map(c => c.localId);
      const count = countFor(meta, lang, setId);
      const rest = listed.slice(1).map(n => `EN_${setId}-${n}`);
      const open = setTally(rest, setId, 'EN', setSize(count), listed);
      const row = setTally(rest, setId, 'EN', setSize(count, extra.length));
      assert.ok(open.pct < 100, `${lang} ${setId} opened: ${open.pct}%`);
      assert.ok(row.pct < 100, `${lang} ${setId} in the set list: ${row.pct}%`);
      sets++;
      if (extra.length) added++;
    }
  }
  assert.ok(sets > 1000 && added > 0, `${sets} sets looked at, ${added} with cards added`);
});

test('the tally is of one set in one language', () => {
  const ids = ['EN_sv05-1', 'EN_sv05-2', 'DE_sv05-1', 'IT_sv05-9', 'EN_base1-4', 'EN_swshp-SWSH001'];
  const cards = (setId, badge) => setTally(ids, setId, badge, null).cards;
  assert.equal(cards('sv05', 'EN'), 2);
  assert.equal(cards('sv05', 'DE'), 1); // its own goal
  assert.equal(cards('sv05', 'FR'), 0);
  assert.equal(cards('swshp', 'EN'), 1);
  assert.equal(cards(null, 'EN'), 0);
});

test('belongsToSet: the whole set id, never a prefix of another (Clear this set uses it)', () => {
  assert.equal(belongsToSet('EN_sv05-163', 'sv05'), true);
  assert.equal(belongsToSet('DE_sv05-1', 'sv05'), true);
  assert.equal(belongsToSet('EN_sv05a-1', 'sv05'), false);
  assert.equal(belongsToSet('EN_tk-ex-latia-3', 'tk-ex-latia'), true); // ids with hyphens
  assert.equal(belongsToSet('DE_sv05-1', 'sv05', 'DE'), true);
  assert.equal(belongsToSet('DE_sv05-1', 'sv05', 'EN'), false); // its own goal
  assert.equal(belongsToSet('EN_sv05-163', ''), false);
  assert.equal(belongsToSet('EN_sv05-163', null), false);
  assert.equal(belongsToSet('JP_cyber-judge_1', 'cyber-judge'), false); // JP ids never parse
});

test('a set is named in the language it is browsed in, then English, then any', () => {
  const meta = { names: { en: { 'sv03.5': '151' }, th: { SV2a: 'การ์ด 151' }, de: { 'sv03.5': 'Karten 151' } } };
  assert.equal(setDisplayName(meta, 'sv03.5'), '151');
  assert.equal(setDisplayName(meta, 'sv03.5', 'de'), 'Karten 151');
  assert.equal(setDisplayName(meta, 'sv03.5', 'fr'), '151');
  assert.equal(setDisplayName(meta, 'SV2a', 'en'), 'การ์ด 151');
  assert.equal(setDisplayName(meta, 'nope'), null);
  assert.equal(setDisplayName(null, 'sv03.5'), null);
});

// ── picker list ───────────────────────────────────────────────────────────────
// Shaped like the real data/sets.json: flat maps holding the UNION across languages,
// with `lang` carrying only the values that differ from them.
const META = {
  names: {
    en: { sv05: 'Temporal Forces', base1: 'Base Set', bw4: 'Next Destinies', odd: 'Oddity', A1: 'Genetic Apex' },
    de: { sv05: 'Temporalkräfte', base1: 'Basis-Set', A1: 'Genetische Apex' },
    th: { CS1a: 'ชุดไทย' },
  },
  dates: { sv05: '2024-03-22', base1: '1999-01-09', bw4: '2012-08-15', A1: '2024-10-30', CS1a: '2020-01-01' },
  symbols: { sv05: 'https://x/sv05.webp' },
  logos: { sv05: 'https://x/sv05-logo.webp' },
  counts: { sv05: { official: 162, total: 218 }, A1: { official: 226, total: 286 } },
  setSeries: { sv05: 'sv', base1: 'base', bw4: 'bw', A1: 'tcgp', CS1a: 'S' },
  series: {
    en: [
      { id: 'sv', name: 'Scarlet & Violet', date: '2023-03-31' },
      { id: 'bw', name: 'Black & White', date: '2011-04-25' },
      { id: 'base', name: 'Base', date: '1999-01-09' },
    ],
    th: [{ id: 'S', name: 'ซอร์ด', date: '2020-01-01' }],
  },
  lang: { de: { counts: { A1: { official: 226, total: 226 } } }, th: { dates: { CS1a: '2021-06-01' }, noCards: ['CS1a'] } },
};

test('the picker list is newest first, with undated sets last', () => {
  // A1 is TCG Pocket and excluded by default, so it is absent even though it is newest.
  assert.deepEqual(
    buildSetList(META).map(r => r.id),
    ['sv05', 'bw4', 'base1', 'odd'],
  );
});

test('each picker row carries everything the card renders', () => {
  const [first] = buildSetList(META);
  assert.deepEqual(first, {
    id: 'sv05',
    name: 'Temporal Forces',
    date: '2024-03-22',
    symbol: 'https://x/sv05.webp',
    logo: 'https://x/sv05-logo.webp',
    count: { official: 162, total: 218 },
    serie: 'sv',
    empty: false,
  });
});

test('a set with no count carries null, not zero', () => {
  const row = buildSetList(META).find(r => r.id === 'base1');
  assert.equal(row.count, null);
  assert.equal(row.symbol, null);
});

test('buildSetList survives a PRE-UPGRADE sets.json with none of the new keys', () => {
  // Every snapshot built before the picker lacks setSeries/series/lang entirely, and a
  // deployment serving one must keep working rather than throwing on boot.
  const rows = buildSetList({ names: { en: { a: 'A' } }, dates: {}, symbols: {} });
  assert.deepEqual(rows, [{ id: 'a', name: 'A', date: null, symbol: null, logo: null, count: null, serie: 'other', empty: false }]);
  assert.deepEqual(buildSetList({}), []);
  assert.deepEqual(buildSetList(), []);
});

// ── language filtering ────────────────────────────────────────────────────────
test('a language returns only its own sets, named in it', () => {
  const de = buildSetList(META, { lang: 'de' });
  assert.deepEqual(
    de.map(r => r.id),
    ['sv05', 'base1'],
    'A1 is digital, bw4 has no German name',
  );
  assert.equal(de[0].name, 'Temporalkräfte');
});

test('a disjoint namespace lists its own sets only', () => {
  // Thai sets share no ids with English — they are different products, not translations.
  const th = buildSetList(META, { lang: 'th' });
  assert.deepEqual(
    th.map(r => r.id),
    ['CS1a'],
  );
  assert.equal(th[0].name, 'ชุดไทย');
});

test('a language absent from the snapshot returns [] rather than throwing', () => {
  assert.deepEqual(buildSetList(META, { lang: 'ja' }), []);
});

test('per-language overrides beat the flat map; everything else falls through', () => {
  // Thai's date for CS1a differs from the flat map's; German has no date override at all.
  assert.equal(buildSetList(META, { lang: 'th' })[0].date, '2021-06-01', 'override wins');
  assert.equal(META.dates.CS1a, '2020-01-01', 'flat map itself is untouched');
  assert.equal(buildSetList(META, { lang: 'de' })[0].date, '2024-03-22', 'falls through to flat');
});

test('cardCount overrides are honoured — they genuinely differ per language', () => {
  // A1 is 226/286 in English and 226/226 in German. Digital, so ask for it explicitly.
  const en = buildSetList(META, { includeDigital: true }).find(r => r.id === 'A1');
  const de = buildSetList(META, { lang: 'de', includeDigital: true }).find(r => r.id === 'A1');
  assert.deepEqual(en.count, { official: 226, total: 286 });
  assert.deepEqual(de.count, { official: 226, total: 226 });
});

test('dateFor / countFor resolve override → flat → null, never 0 or emptystring', () => {
  assert.equal(dateFor(META, 'th', 'CS1a'), '2021-06-01');
  assert.equal(dateFor(META, 'en', 'sv05'), '2024-03-22');
  assert.equal(dateFor(META, 'en', 'nope'), null);
  assert.equal(dateFor({}, 'en', 'x'), null);
  assert.equal(countFor(META, 'en', 'nope'), null);
  assert.equal(countFor(undefined, 'en', 'x'), null);
});

test('sets with no card list in this language are flagged empty', () => {
  assert.equal(buildSetList(META, { lang: 'th' })[0].empty, true);
  assert.equal(buildSetList(META)[0].empty, false);
});

// ── digital exclusion ─────────────────────────────────────────────────────────
test('TCG Pocket sets are excluded by default and included on request', () => {
  assert.equal(
    buildSetList(META).some(r => r.id === 'A1'),
    false,
  );
  assert.equal(
    buildSetList(META, { includeDigital: true }).some(r => r.id === 'A1'),
    true,
  );
});

test('isDigitalOnly identifies the tcgp series and nothing else', () => {
  assert.equal(isDigitalOnly('A1', META.setSeries), true);
  assert.equal(isDigitalOnly('sv05', META.setSeries), false);
  assert.equal(isDigitalOnly('CS1a', META.setSeries), false);
  // Absent ≠ excluded: an unmapped set must still be pickable.
  assert.equal(isDigitalOnly('unknown', META.setSeries), false);
  assert.equal(isDigitalOnly('A1', {}), false);
});

// ── picker languages ──────────────────────────────────────────────────────────
test('pickerLanguages reports each language with its set count, digital excluded', () => {
  const langs = pickerLanguages(META);
  assert.deepEqual(
    langs.map(l => [l.code, l.count]),
    [
      ['en', 4],
      ['de', 2],
      ['th', 1],
    ],
  );
  assert.equal(langs[0].badge, 'EN');
});

test('pickerLanguages skips languages the snapshot has nothing for', () => {
  assert.deepEqual(pickerLanguages({}), []);
  assert.deepEqual(pickerLanguages({ names: { en: {} } }), []);
});

// ── sorting ───────────────────────────────────────────────────────────────────
test('sortSetRows flips direction but keeps undated LAST either way', () => {
  const rows = buildSetList(META);
  assert.deepEqual(
    sortSetRows(rows).map(r => r.id),
    ['sv05', 'bw4', 'base1', 'odd'],
  );
  assert.deepEqual(
    sortSetRows(rows, { asc: true }).map(r => r.id),
    ['base1', 'bw4', 'sv05', 'odd'],
  );
});

// ── series grouping ───────────────────────────────────────────────────────────
test('groups are ordered newest series first, with names from the series list', () => {
  const groups = groupSetsBySeries(buildSetList(META), META.series.en);
  assert.deepEqual(
    groups.map(g => [g.id, g.name]),
    [
      ['sv', 'Scarlet & Violet'],
      ['bw', 'Black & White'],
      ['base', 'Base'],
      ['other', 'Other sets'],
    ],
  );
  assert.deepEqual(
    groups[0].rows.map(r => r.id),
    ['sv05'],
  );
});

test('a set whose series is unknown lands in "Other sets", never dropped', () => {
  const groups = groupSetsBySeries(buildSetList(META), META.series.en);
  const other = groups.find(g => g.id === 'other');
  assert.deepEqual(
    other.rows.map(r => r.id),
    ['odd'],
  );
});

test('asc flips BOTH the group order and the rows inside each group', () => {
  const rows = [
    { id: 'sv05', name: 'a', date: '2024-03-22', serie: 'sv' },
    { id: 'sv01', name: 'b', date: '2023-03-31', serie: 'sv' },
    { id: 'bw4', name: 'c', date: '2012-08-15', serie: 'bw' },
  ];
  const desc = groupSetsBySeries(rows, META.series.en);
  const asc = groupSetsBySeries(rows, META.series.en, { asc: true });
  assert.deepEqual(
    desc.map(g => g.id),
    ['sv', 'bw'],
  );
  assert.deepEqual(
    desc[0].rows.map(r => r.id),
    ['sv05', 'sv01'],
  );
  assert.deepEqual(
    asc.map(g => g.id),
    ['bw', 'sv'],
    'group order flips',
  );
  assert.deepEqual(
    asc[1].rows.map(r => r.id),
    ['sv01', 'sv05'],
    'row order flips too',
  );
});

test('a series with no matching rows produces no empty group', () => {
  const groups = groupSetsBySeries([{ id: 'sv05', name: 'a', date: '2024-03-22', serie: 'sv' }], META.series.en);
  assert.deepEqual(
    groups.map(g => g.id),
    ['sv'],
  );
});

test('grouping an empty list gives an empty list', () => {
  assert.deepEqual(groupSetsBySeries([], META.series.en), []);
  assert.deepEqual(groupSetsBySeries([]), []);
});

test('a disjoint namespace groups by its OWN series list', () => {
  const groups = groupSetsBySeries(buildSetList(META, { lang: 'th' }), META.series.th);
  assert.deepEqual(
    groups.map(g => [g.id, g.name]),
    [['S', 'ซอร์ด']],
  );
});

// ── search ────────────────────────────────────────────────────────────────────
test('search matches name or set id, case-insensitively', () => {
  const row = { id: 'sv05', name: 'Temporal Forces' };
  for (const q of ['temporal', 'FORCES', 'sv05', 'SV0', ' sv05 ', '']) {
    assert.equal(matchesSetQuery(row, q), true, `expected a match for "${q}"`);
  }
  assert.equal(matchesSetQuery(row, 'base'), false);
});

test('search tolerates missing fields and a missing query', () => {
  assert.equal(matchesSetQuery({}, 'x'), false);
  assert.equal(matchesSetQuery({ id: 'a' }, null), true);
  assert.equal(matchesSetQuery({ id: 'a' }, undefined), true);
});

// ── the denominator, as TCGdex sends it ───────────────────────────────────────
test('cardCount {official,total} is read as-is', () => {
  // Verified live: sv05 is 162 official / 218 total — the difference is secret rares.
  assert.deepEqual(readCardCount({ official: 162, total: 218 }), { official: 162, total: 218 });
  assert.deepEqual(readCardCount({ official: 102, total: 102 }), { official: 102, total: 102 });
});

test('a bare number, which some deployments send instead, still works', () => {
  assert.deepEqual(readCardCount(102), { official: 102, total: 102 });
});

test('a half-populated cardCount fills the missing side rather than reporting zero', () => {
  // A zero denominator and an absent one are both "unknown", but a zero would divide.
  assert.deepEqual(readCardCount({ official: 162 }), { official: 162, total: 162 });
  assert.deepEqual(readCardCount({ total: 218 }), { official: 218, total: 218 });
});

test('no usable count gives null, so the set is ABSENT from the map', () => {
  // Present-as-zero would render "0 / 0 complete" for a set whose size is simply
  // unknown; absent renders '—'.
  for (const bad of [null, undefined, {}, { official: 0, total: 0 }, 0, -5, 'x', []]) {
    assert.equal(readCardCount(bad), null, `for ${JSON.stringify(bad)}`);
  }
});

// ── storage-key convention ────────────────────────────────────────────────────
test('the new keys follow tcg<Thing>_v<N>, so export/backup picks them up for free', () => {
  // storage.keys('tcg') is what drives exportData — a key that misses the prefix is
  // silently left out of every backup the user takes.
  for (const key of [SETTARGETSTORE, SETCHKSTORE, SETPICKERSTORE]) {
    assert.match(key, /^tcg[A-Za-z]+_v\d+$/, `${key} does not follow the naming convention`);
  }
});

test('the single-set checklist is a DIFFERENT key from the other two', () => {
  // The separate-checklists decision lives or dies on this.
  assert.notEqual(SETCHKSTORE, CHKSTORE);
  assert.notEqual(SETCHKSTORE, TMSSTORE);
  assert.equal(new Set([SETCHKSTORE, CHKSTORE, TMSSTORE]).size, 3);
});

// A gallery is a set of its own at TCGdex, and may count along with the set it came out of.
const GALLERY_META = {
  names: { en: { swsh9: 'Brilliant Stars', swsh9tg: 'Brilliant Stars Trainer Gallery', swsh8: 'Fusion Strike' }, th: { swsh9: 'x' } },
  counts: { swsh9: { total: 186 }, swsh9tg: { total: 30 }, swsh8: { total: 284 } },
};

test('a joined gallery leaves the list of sets, and its set says so', () => {
  const rows = joined => buildSetList(GALLERY_META, { joined: new Set(joined) });
  assert.deepEqual(
    rows([])
      .map(r => r.id)
      .sort(),
    ['swsh8', 'swsh9', 'swsh9tg'],
  );
  const [row] = rows(['swsh9']).filter(r => r.id === 'swsh9');
  assert.deepEqual(row.gallery, { id: 'swsh9tg', label: 'Trainer Gallery', count: { total: 30 } });
  assert.equal(
    rows(['swsh9']).some(r => r.id === 'swsh9tg'),
    false,
  );
  assert.ok(matchesSetQuery(row, 'gallery') && matchesSetQuery(row, 'swsh9tg'), 'and is still found');
  assert.equal(buildSetList(GALLERY_META, { lang: 'th', joined: new Set(['swsh9']) })[0].gallery, undefined, 'none in this language');
});

test('Home counts a joined gallery with its set, and apart again when it is not', () => {
  const ids = ['EN_swsh9-1', 'EN_swsh9tg-TG01', 'EN_swsh9tg-TG02'];
  const both = startedSets(ids, GALLERY_META, new Map(), new Set(['swsh9']));
  assert.deepEqual(
    both.map(r => [r.id, r.plus, r.owned, r.total]),
    [['swsh9', 'Trainer Gallery', 3, 216]],
  );
  const apart = startedSets(ids, GALLERY_META).map(r => [r.id, r.plus, r.owned, r.total]);
  assert.deepEqual(apart.sort(), [
    ['swsh9', undefined, 1, 186],
    ['swsh9tg', undefined, 2, 30],
  ]);
});

test('where a gallery opens, and what two parts add up to', () => {
  assert.equal(shownSet('swsh9tg', new Set(['swsh9'])), 'swsh9');
  assert.equal(shownSet('swsh9tg', new Set()), 'swsh9tg');
  assert.equal(shownSet(null, new Set(['swsh9'])), null);
  assert.equal(galleryOf('constructor'), null);
  assert.deepEqual(
    sumTallies([
      { cards: 1, total: 186 },
      { cards: 30, total: 30 },
    ]),
    { cards: 31, total: 216, pct: 14 },
  );
  assert.equal(
    sumTallies([
      { cards: 1, total: null },
      { cards: 1, total: 30 },
    ]).total,
    null,
  );
});

test('every gallery written down is in the snapshot, beside its set', () => {
  const meta = JSON.parse(readFileSync(new URL('../data/sets.json', import.meta.url), 'utf8'));
  const mains = Object.keys(meta.names.en).filter(galleryOf);
  assert.equal(mains.length, 9);
  for (const id of mains) {
    const g = galleryOf(id).id;
    assert.ok(meta.names.en[g], g);
    assert.equal(meta.dates[g], meta.dates[id], `${g} came out with ${id}`);
    assert.equal(meta.setSeries[g], meta.setSeries[id]);
  }
});
