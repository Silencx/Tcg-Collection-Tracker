// The BW/XY/SM reverse-holo rule checked against TCGplayer (tools/lib/reverse-check.mjs),
// and the committed answer the app reads (data/reverse-check.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkReverses, formatConfirmed, reverseGroups, reverseRows } from '../tools/lib/reverse-check.mjs';
import { hasInferred, readConfirmed, readPrintOverrides, withConfirmed } from '../js/api/print-overrides-model.js';
import { REVERSE_GAP, variantBadges } from '../js/api/variants.js';

const FLAGS = { normal: true, reverse: false, holo: false, firstEdition: false, wPromo: false };
const card = (n, name, o = {}) => ({
  id: `bw1-${n}`,
  localId: String(n),
  name,
  rarity: 'Common',
  category: 'Pokemon',
  set: { id: 'bw1' },
  variants: FLAGS,
  ...o,
});
const product = (id, number, name) => ({ productId: id, name, extendedData: [{ name: 'Number', value: `${number}/114` }] });
const NORMAL = ['Normal'],
  BOTH = ['Normal', 'Reverse Holofoil'];
const run = (cards, products) =>
  checkReverses(
    cards,
    new Map([['bw1', { name: 'Black and White', products: products.map(([p]) => p) }]]),
    new Map(products.map(([p, kinds]) => [p.productId, kinds])),
  );
const numbers = list => list.map(c => c.number);

test('each inferred reverse is confirmed, absent or unchecked; one against the rule is extra', () => {
  const res = run(
    [
      card(1, 'Snivy'),
      card(2, 'Servine'),
      card(3, 'Serperior'),
      card(4, 'Pansage'),
      card(5, 'Reshiram', { rarity: 'Ultra Rare' }),
      card(6, 'Zekrom', { rarity: 'Ultra Rare' }),
      card(7, 'Tepig', { variants: { ...FLAGS, reverse: true } }),
      card(8, 'Seedot', { set: { id: 'sv05' } }),
    ],
    [
      [product(1, '001', 'Snivy'), BOTH],
      [product(2, '002', 'Servine'), NORMAL],
      [product(4, '004', 'Pansage'), []],
      [product(5, '005', 'Reshiram'), BOTH],
      [product(6, '006', 'Zekrom'), ['Holofoil']],
      [product(7, '007', 'Tepig'), NORMAL],
    ],
  );
  assert.deepEqual(numbers(res.confirmed), ['1']);
  assert.deepEqual(numbers(res.absent), ['2']);
  assert.deepEqual(
    res.unchecked.map(c => [c.number, c.reason]),
    [
      ['3', 'no product'],
      ['4', 'no printings'],
    ],
  );
  assert.deepEqual(numbers(res.extra), ['5']);
  assert.equal(res.agreed, 1, 'Zekrom; a reverse TCGdex lists itself is not checked');
  assert.deepEqual(
    readPrintOverrides({ prints: reverseRows(res, 9) }).map(r => [r.card, r.type, !!r.absent]),
    [
      ['bw1-2', 'reverse', true],
      ['bw1-5', 'reverse', false],
    ],
  );
});

test('a special print of the card says nothing about its plain reverse', () => {
  const res = run(
    [card(1, 'Snivy'), card(2, 'Servine')],
    [
      [product(1, '001', 'Snivy'), NORMAL],
      [product(2, '001', 'Snivy (Cosmos Holo)'), BOTH],
      [product(3, '002', 'Servine (Prerelease)'), BOTH],
    ],
  );
  assert.deepEqual([numbers(res.confirmed), numbers(res.absent), numbers(res.unchecked)], [[], ['1'], ['2']]);
});

test('a card TCGplayer words another way is still the card; another card is a conflict', () => {
  const res = run(
    [card(1, 'Nidoran♀'), card(2, 'Sceptile'), card(3, 'Pikachu'), card(4, 'Eevee')],
    [
      [product(1, '001', 'Nidoran F'), BOTH],
      [product(2, '002', 'Sceptile (Omega)'), BOTH],
      [product(3, '003', 'Raichu'), BOTH],
      [product(4, '004', 'Eevee (4)'), BOTH],
    ],
  );
  assert.deepEqual(numbers(res.confirmed), ['1', '2', '4']);
  assert.deepEqual(numbers(res.unchecked), ['3']);
  assert.deepEqual(res.conflicts, [{ lang: 'en', set: 'bw1', number: '3', what: 'name', ours: 'Pikachu', theirs: 'Raichu' }]);
});

test("only the groups of the rule's sets are used", () => {
  const ours = new Map([
    ['bw1', { name: 'Black & White', numbers: new Map() }],
    ['sv05', { name: 'Temporal Forces', numbers: new Map() }],
  ]);
  const groups = [
    { id: 1, name: 'Black and White', products: [product(1, '1', 'Snivy')] },
    { id: 2, name: 'SV05: Temporal Forces', products: [product(2, '1', 'Seedot')] },
  ];
  assert.deepEqual(
    [...reverseGroups(groups, ours)].map(([id, g]) => [id, g.id]),
    [['bw1', 1]],
  );
});

test('a confirmed reverse loses its mark and keeps its print; others are untouched', () => {
  const v = { ...FLAGS, reverse: true, inferred: ['reverse'] };
  const cards = [{ id: 'bw1-1', variants: v }, { id: 'bw1-2', variants: v }, { id: 'bw1-3' }];
  const out = withConfirmed(cards, readConfirmed({ confirmed: { bw1: ['1', 7], bad: 'x' } }));
  assert.deepEqual(out[0].variants, { ...FLAGS, reverse: true });
  assert.equal(variantBadges(out[0].variants)[0].inferred, undefined);
  assert.equal(out[1], cards[1]);
  assert.deepEqual(v.inferred, ['reverse'], "the source's object is not changed");
  assert.equal(withConfirmed(cards, readConfirmed(null)), cards, 'no file: as before');
  assert.equal(hasInferred([{ id: 'x' }, null]), false);
});

test("the committed file reads, is as the tool writes it, and stays inside the rule's sets", () => {
  const text = readFileSync(new URL('../data/reverse-check.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const { confirmed } = JSON.parse(text);
  assert.equal(formatConfirmed(Object.entries(confirmed).flatMap(([set, list]) => list.map(number => ({ set, number })))), text);
  assert.ok(Object.keys(confirmed).every(id => REVERSE_GAP.has(id)));
  assert.ok(readConfirmed({ confirmed }).size > 2500);
});
