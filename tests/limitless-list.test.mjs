// Cards and pictures only Limitless TCG has (tools/jp-limitless.mjs, tools/en-images.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { artLabel, hostedEnKey } from '../js/api/card-image-model.js';
import { withExtraKeys } from '../js/api/jp-model.js';
import { planLimitlessImages } from '../tools/lib/en-images.mjs';
import { EXTRA_SETS, limitlessPromoRows, limitlessSet, mergeExtra } from '../tools/lib/jp-check.mjs';
import { limitlessList, parseLimitlessList } from '../tools/lib/limitless.mjs';

const CDN = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc';
const tr = (no, name, kind) =>
  `<tr class="x" data-hover="${CDN}/MEE/MEE_${no}_R_JP_XS.png"><td>MEE</td><td><a href="#">${no}</a></td>\n<td>${name}</td><td>${kind}</td></tr>`;
const catalog = [
  { name: 'Eevee', dex: 133 },
  { name: 'Pikachu', dex: 25 },
];
const LIST = parseLimitlessList(
  `<table><tr><th>No.</th></tr>${tr(8, 'Eevee', '<b>C</b> Basic')}${tr(9, 'Pikachu &amp; Eevee ex', 'C Basic')}${tr(14, 'Eevee&#039;s Balloon', 'Tool')}</table>`,
);

test('a list page gives number, name, kind and the scan at the size the app shows', () => {
  assert.deepEqual(LIST[1], { number: '9', name: 'Pikachu & Eevee ex', kind: 'C Basic', url: `${CDN}/MEE/MEE_9_R_JP_SM.png` });
  assert.equal(LIST[2].name, "Eevee's Balloon");
});

test('a page without cards stops the run, so nothing is written', async () => {
  const answer = (ok, body) => async () => ({ ok, status: ok ? 200 : 404, text: async () => body });
  await assert.rejects(limitlessList('X', {}, answer(true, '<p>moved</p>')), /no cards for X/);
  await assert.rejects(limitlessList('X', {}, answer(false, '')), /HTTP 404/);
});

test('a set gets its Pokémon cards only, a Trainer named after one left out', () => {
  const { set, rows } = limitlessSet('MEE', LIST, catalog);
  assert.deepEqual(rows, [
    [set.key, '008/019', 'Eevee', null, '8'],
    [set.key, '009/019', 'Pikachu & Eevee ex', null, '9'],
  ]);
  assert.deepEqual([set.cards, set.limitless, 'printed' in set], [3, 'MEE', false]);
});

test('promos we list already are not added again', () => {
  const rows = limitlessPromoRows(LIST, { code: 'MP', set: 'p', tail: '/M-P', have: ['008/M-P'], catalog, issue: 5 });
  assert.deepEqual(
    rows.map(r => [r.number, r.dexId.toSorted((a, b) => a - b), r.source]),
    [['009/M-P', [25, 133], 'https://limitlesstcg.com/cards/jp/MP/9']],
  );
});

test('a rerun for one source keeps the sets of the other', () => {
  const { MC, MEE } = EXTRA_SETS;
  const mc = { sets: [{ key: MC.key }], rows: [[MC.key, '1']] },
    mee = { sets: [{ key: MEE.key }], rows: [[MEE.key, '1']] };
  const both = mergeExtra(mc, mee);
  assert.deepEqual(
    both.sets.map(s => s.key),
    [MC.key, MEE.key],
  );
  assert.deepEqual(mergeExtra(both, mc), both);
});

test('a new set keeps its key though a published one has the same code', () => {
  const prior = [{ key: 'old-kit', name: 'Old Kit', code: 'MG' }],
    sets = [
      { name: 'Old Kit', code: 'MG' },
      { name: 'Special Deck Set', code: 'mG' },
    ];
  assert.deepEqual(withExtraKeys(prior, sets, [EXTRA_SETS.MG]).at(-1), { key: EXTRA_SETS.MG.key, name: 'Special Deck Set', code: 'mG' });
});

test('English pictures: number and name agree, and two cards with one name get none', () => {
  const url = `${CDN}i/x.png`;
  const lists = new Map([
    ['swshp', [{ number: '301', name: 'Lugia V', url }]],
    [
      '30th-c',
      [
        { number: '2', name: 'Charizard', url: 'https://other.test/x.png' },
        { number: 'CC2', name: 'Charizard', url },
        { number: 'CC12', name: 'Palkia LV.X', url },
        { number: 'CC16', name: 'Darkrai & Cresselia LEGEND', url },
      ],
    ],
  ]);
  const cards = [
    ['swshp', 'SWSH301', 'Lugia V'],
    ['swshp', 'SWSH300', 'Lugia V'],
    ['30th-c', '001', 'Charizard'],
    ['30th-c', '022', 'Palkia'],
    ['30th-c', '019', 'Darkrai & Cresselia LEGEND'],
    ['30th-c', '020', 'Darkrai & Cresselia LEGEND'],
  ].map(([set, number, name]) => ({ set, number, name }));
  assert.deepEqual(
    planLimitlessImages(cards, lists).map(p => p.id),
    ['swshp-SWSH301', '30th-c-001', '30th-c-022'],
  );
});

test('a Classic Pokémon shows the Japanese card, marked, and the names agree', () => {
  assert.equal(hostedEnKey('en', 'clc', '003', true), 'jp/pokemon-tcg-classic-charizard/3');
  assert.equal(hostedEnKey('en', 'clc', '003', false), 'en/clc/003');
  assert.equal(hostedEnKey('en', 'clc', '018', true), 'en/clc/018', 'Trainers have other numbers there');
  assert.equal(artLabel('/img/jp/x/3-low.jpg', 'EN'), 'JP art');
  assert.equal(artLabel('/img/jp/x/3-low.jpg', 'JP'), null);

  const read = f => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
  const images = read('img-index.json').images,
    names = new Map();
  for (const l of 'abcdefghijklmnopqrstuvwxyz') for (const r of read(`jp-cat/cards-${l}.json`).rows) names.set(`jp/${r[0]}/${r[4]}`, r[2]);
  const classic = read('overrides.json').overrides.filter(r => /^cl[vcb]$/.test(r.set) && Number(r.number) <= 17);
  assert.equal(classic.length, 51);
  for (const c of classic) {
    const key = hostedEnKey('en', c.set, c.number, true);
    assert.equal(names.get(key).toLowerCase(), c.name.toLowerCase(), key);
    assert.ok(images[key].sizes.low, key);
  }
});
