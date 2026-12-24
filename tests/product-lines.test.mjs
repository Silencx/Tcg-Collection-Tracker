// TCGplayer's product lines that are no set of ours, read as prints of the cards they
// reprint (tools/lib/product-lines.mjs, through tools/lib/stamped.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playerStamp, productLine, stampWords } from '../tools/lib/product-lines.mjs';
import { stampedPrintOf, stampedPrintRows } from '../tools/lib/stamped.mjs';
import { catalogueIndex } from '../tools/lib/jumbo.mjs';
import { loose } from '../tools/lib/tcgcsv.mjs';
import { formatPrintOverrides } from '../tools/lib/print-overrides.mjs';
import { readPrintOverrides, withPrintOverrides } from '../js/api/print-overrides-model.js';

let nextId = 1;
const product = (number, name) => ({ productId: nextId++, name, extendedData: [{ name: 'Number', value: number }] });
const index = catalogueIndex([
  ['sv08', '19', 'Ceruledge'],
  ['sm3', '41', 'Alolan Raichu'],
  ['xy4', '66', 'Aegislash'],
  ['bw8', '120', 'Bicycle'],
  ['bw4', '20', 'Chandelure'],
  ['xyp', 'XY01', 'Chespin'],
  ['ex3', '15', 'Altaria'],
  ['swsh1', '48', 'Pikachu'],
  ['swsh9', '147', "Professor's Research (Professor Rowan)"],
  ['pl3', '17', 'Butterfree FB'],
]);
const counts = {
  sv08: { official: 191 },
  sm3: { official: 147 },
  xy4: { official: 119 },
  bw8: { official: 135 },
  bw4: { official: 99 },
  ex3: { official: 97 },
  swsh1: { official: 202 },
  swsh9: { official: 172 },
  pl3: { official: 147 },
};
const opts = { counts, setNames: new Set(['Next Destinies'].map(loose)), promoSets: new Set(['xyp']), words: new Set(['chris-fulop']) };
const of = (group, number, name) => stampedPrintOf(product(number, name), group, index, opts);

test('a line stamps every product in it, and a foil is a second print', () => {
  const pp = 'Prize Pack Series Cards';
  assert.deepEqual(of(pp, '019/191', 'Ceruledge - 019/191'), { card: 'sv08-19', stamp: ['player-rewards-program'] });
  assert.deepEqual(of(pp, '019/191', 'Ceruledge - 019/191 (Cosmos Holo)'), {
    card: 'sv08-19',
    stamp: ['player-rewards-program'],
    foil: 'cosmos',
  });
  assert.deepEqual(of(pp, '019/191', 'Ceruledge - 019/191 (Prize Pack Series 7)'), { card: 'sv08-19', stamp: ['player-rewards-program'] });
  assert.match(of(pp, '019/191', 'Ceruledge - 019/191 (Prerelease)').reason, /"Prerelease"/, 'a line that is closed takes no other stamp');
  assert.equal(of(pp, '147/172', "Professor's Research [Professor Rowan] - 147/172").card, 'swsh9-147', 'the bracket is part of the name');
  assert.deepEqual(of('Trick or Trade BOOster Bundle 2023', '019/191', 'Ceruledge').stamp, ['trick-or-trade']);
  assert.deepEqual(of('First Partner Pack', 'XY01', 'Chespin'), {
    card: 'xyp-XY01',
    stamp: ['25th-celebration'],
    size: 'jumbo',
    promo: true,
  });
});

test("a World Championship deck card carries its player, in TCGdex's words only", () => {
  const wc = 'World Championship Decks';
  assert.deepEqual(of(wc, '15/97', 'Altaria - 2004 (Chris Fulop)'), { card: 'ex3-15', stamp: ['chris-fulop'] });
  assert.equal(of(wc, '15/97', 'Altaria - 2013 (Ian Whiton)').reason, 'a player TCGdex has no word for');
  assert.equal(playerStamp('Jeremy Scharff-Kim'), 'jeremy-scharff-kim');
  assert.equal(playerStamp('Ross Cawthon'), 'ross-cawthorn', 'as TCGdex spells it');
  assert.deepEqual([...stampWords([{ variants_detailed: [{ stamp: ['staff', 'wotc'] }, { stamp: null }] }, {}])], ['staff', 'wotc']);
});

test('league notes count in the eras TCGdex uses the word for', () => {
  const lc = 'League & Championship Cards';
  assert.deepEqual(of(lc, '66/119', 'Aegislash - 66/119 (Pokemon League) [1st Place]').stamp, ['poke-ball-league', '1st-place']);
  assert.deepEqual(of(lc, '41/147', 'Alolan Raichu - 41/147 (League Challenge) [2nd Place]').stamp, ['poke-ball-league', '2nd-place']);
  assert.match(of(lc, '41/147', 'Alolan Raichu - 41/147 (League Challenge)').reason, /League Challenge/, 'no placing');
  assert.match(
    of(lc, '120/135', 'Bicycle - 120/135 (Pokemon League) [Staff]').reason,
    /Pokemon League/,
    'the last Black & White sets have another stamp',
  );
  assert.equal(of(lc, '17/147', 'Butterfree FB - 17/147 (League Promo)').foil, 'league');
});

test('a line with no word at TCGdex gets none, and says why', () => {
  assert.equal(of('Battle Academy 2022', '41/147', 'Alolan Raichu - 41/147 (#1 Cinderace Stamped)'), null);
  assert.match(productLine('Battle Academy 2022').why, /no word/);
  assert.equal(productLine('XY Promos'), null, 'a promo set is no product line');
});

const print = (type, stamp = null, foil = null, size = 'standard') => ({ type, stamp, foil, size, subtype: null });
const rowsOf = (group, products, tcgdex, more = {}) =>
  stampedPrintRows([{ name: group, products }], index, { ...opts, tcgdex: new Map(tcgdex), issue: 24, ...more });

test('TCGplayer selling a stamp with and without a foil makes two prints; one product, one print', () => {
  const plain = product('019/191', 'Ceruledge - 019/191'),
    cosmos = product('019/191', 'Ceruledge - 019/191 (Cosmos Holo)');
  const td = [['sv08-19', { flags: { holo: true }, prints: [print('normal', ['player-rewards-program'])] }]];
  const both = rowsOf('Prize Pack Series Cards', [plain, cosmos], td);
  assert.deepEqual(
    both.rows.map(r => [r.type, r.foil, r.stamp]),
    [['holo', 'cosmos', ['player-rewards-program']]],
  );
  assert.deepEqual(both.lines.get('Prize Pack Series Cards'), { listed: 1, added: 1, left: 0 });
  assert.deepEqual(rowsOf('Prize Pack Series Cards', [cosmos], td).rows, [], 'the only one sold is the one TCGdex lists');
});

test('a theme deck card without its holo foil is a plain print the card lacks', () => {
  const deck = product('20/99', 'Chandelure - 20/99 (Next Destinies)');
  const run = (flags, sells) =>
    rowsOf('Deck Exclusives', [deck], [['bw4-20', { flags, prints: [] }]], { printings: new Map([[deck.productId, sells]]) });
  const { rows } = run({ holo: true, reverse: true }, ['Normal']);
  assert.deepEqual(
    rows.map(({ card, type, stamp, foil }) => ({ card, type, stamp, foil })),
    [{ card: 'bw4-20', type: 'normal', stamp: undefined, foil: undefined }],
  );
  assert.deepEqual(run({ holo: true, normal: true }, ['Normal']).rows, [], 'TCGdex lists it');
  assert.match(run({ normal: true }, ['Holofoil']).left[0].reason, /holo finish/);
  const [card] = withPrintOverrides([{ id: 'bw4-20', variants: { holo: true, reverse: true } }], rows);
  assert.deepEqual(card.variants.prints, [{ type: 'holo' }, { type: 'reverse' }, { type: 'normal' }]);
});

test('a shop note adds nothing where TCGdex lists a stamp no product explains', () => {
  const shop = product('048/202', 'Pikachu - 048/202 (GameStop Exclusive)');
  const run = prints => rowsOf('Miscellaneous Cards & Products', [shop], [['swsh1-48', { flags: { normal: true }, prints }]]);
  assert.deepEqual(
    run([print('normal')]).rows.map(r => r.stamp),
    [['gamestop']],
  );
  assert.match(run([print('holo', ['set-logo'])]).left[0].reason, /other stamped prints/);
});

test('a row keeps the finish it was published with: a saved tick names it', () => {
  const p = product('019/191', 'Ceruledge - 019/191');
  const td = [['sv08-19', { flags: { holo: true }, prints: [] }]];
  const { rows } = rowsOf('Prize Pack Series Cards', [p], td, {
    printings: new Map([[p.productId, ['Holofoil']]]),
    was: new Map([['sv08-19|player-rewards-program', 'normal']]),
  });
  assert.equal(rows[0].type, 'normal');
});

test("a row's foil goes through the file and into the card's prints", () => {
  const row = { lang: 'en', card: 'swsh1-48', type: 'holo', foil: 'cosmos', source: 'x', issue: 24 };
  const back = readPrintOverrides(JSON.parse(formatPrintOverrides([row])));
  assert.deepEqual(back, [row]);
  const [card] = withPrintOverrides([{ id: 'swsh1-48', variants: { holo: true } }], back);
  assert.deepEqual(card.variants.prints, [{ type: 'holo' }, { type: 'holo', foil: 'cosmos' }], 'next to the plain holo');
  const [has] = withPrintOverrides([{ id: 'swsh1-48', variants: { holo: true, prints: [{ type: 'holo', foil: 'cosmos' }] } }], back);
  assert.equal(has.variants.prints.length, 1, "stepping aside for TCGdex's own");
  assert.deepEqual(
    readPrintOverrides({
      prints: [
        { ...row, foil: 'Cosmos Holo' },
        { ...row, absent: true },
      ],
    }),
    [],
  );
});
