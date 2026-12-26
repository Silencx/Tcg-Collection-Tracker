// data/cameos.json from the cameo sheet, and Master sets that include cameos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { allParts, idsOfPart, inParts, readCameos } from '../js/api/themes-model.js';
import { listKey, readMset, sameContents } from '../js/ui/mset-model.js';
import { cameosBody, csvRows, packedPrints, sheetRows } from '../tools/lib/cameos.mjs';

const SHEET = `Ndex,Cameo Pokémon,Card name,Set,#,Notes\r
273,Seedot,Shiftry,Temporal Forces,163,\r
,,Tropical Wind,Nintendo Promos,26,\r
,,Koko,Koko Illustration Contest,Twitter,Jumbo\r
274,Nuzleaf,Switch,Ruby & Sapphire,92,"picture, only partially visible"\r
,,,FireRed & LeafGreen,102,\r
,Alolan Nuzleaf,Eevee,Brilliant Stars,TG11,\r
,,Power Spray,Platinum,117,\r
,,Raticate,Temporal Forces,163,\r
,,Pikachu,SWSH Promos,20,\r
`;
const setNames = { sv05: 'Temporal Forces', np: 'Nintendo Black Star Promos', ex1: 'Ruby & Sapphire', ex6: 'FireRed & LeafGreen', swsh9: 'Brilliant Stars', pl1: 'Platinum', swshp: 'SWSH Black Star Promos' }; // prettier-ignore
const cards = [
  ['sv05-163', 'Shiftry'],
  ['np-26', 'Tropical Wind'],
  ['ex1-92', 'Switch'],
  ['ex6-102', 'Switch'],
  ['swsh9tg-TG11', 'Eevee'],
  ['pl1-117', "Team Galactic's Invention G-103 Power Spray"],
  ['swshp-SWSH020', 'Pikachu V'],
].map(([id, name]) => ({ id, name }));
const pokemon = new Map([
  [273, 'Seedot'],
  [274, 'Nuzleaf'],
]);
const built = cameosBody(sheetRows(SHEET), { setNames, cards, pokemon });

test('quotes and commas in the sheet are read', () => {
  assert.deepEqual(csvRows('a,"b, ""c""",\r\nd,e,f'), [
    ['a', 'b, "c"', ''],
    ['d', 'e', 'f'],
  ]);
  assert.throws(() => sheetRows('Name,Card\r\n1,2'), /other columns/);
});

test('each row finds our card, a merged cell counts for all its rows, and another form is the same Pokémon', () => {
  assert.deepEqual(built.body.pokemon, {
    Nuzleaf: { ex1: '92', ex6: '102', pl1: '117', swsh9tg: 'TG11', swshp: 'SWSH020' },
    Seedot: { np: '26', sv05: '163' },
  });
  assert.equal(built.body.cards, 7);
});

test('a card with another name than the sheet says, or a set we have no list of, is left out', () => {
  assert.deepEqual(built.unmatched, ['Raticate · Temporal Forces 163 (ours is Shiftry)']);
  assert.deepEqual([...built.otherSets], [['Koko Illustration Contest', 1]]);
});

const files = readCameos({ ...built.body, builtAt: 'x' });

test('a set has the cameos of its own Pokémon, and only with the switch on', () => {
  const set = readMset({ pokes: ['Seedot'], parts: [['word', 'Rocket']], cameos: true });
  const parts = allParts(set);
  assert.deepEqual(parts, [['word', 'Rocket'], ['cameo', 'Seedot']]); // prettier-ignore
  assert.deepEqual([...idsOfPart(files, parts[1])], ['np-26', 'sv05-163']);
  assert.ok(inParts(parts, { id: 'sv05-163', name: 'Shiftry' }, files));
  assert.ok(!inParts(parts, { id: 'ex1-92', name: 'Switch' }, files));
  assert.ok(!inParts(allParts({ ...set, cameos: false }), { id: 'sv05-163', name: 'Shiftry' }, files));
});

test('the switch is off unless it was turned on, and the list a set had stays good', () => {
  const off = readMset({ pokes: ['Seedot'] }),
    on = readMset({ pokes: ['Seedot'], cameos: true });
  assert.deepEqual([off.cameos, readMset({ cameos: 'yes' }).cameos, on.cameos], [false, false, true]);
  assert.equal(listKey(off), '[["Seedot"],[]]');
  assert.notEqual(listKey(on), listKey(off));
  assert.ok(!sameContents(on, off));
});

test('the built file names Pokémon the app knows and cards of the English list', () => {
  const file = new URL('../data/cameos.json', import.meta.url);
  assert.ok(existsSync(file));
  const json = JSON.parse(readFileSync(file, 'utf8'));
  const known = new Set(JSON.parse(readFileSync(new URL('../data/species.json', import.meta.url), 'utf8')).species.map(s => s[2]));
  assert.ok(json.cards > 1300);
  assert.deepEqual(
    Object.keys(json.pokemon).filter(p => !known.has(p)),
    [],
  );
  assert.ok(readCameos(json).cameo.get('Seedot').has('sv05-163'));
});

test('print variants are stored once per kind and come back per card', () => {
  const holo = { normal: false, holo: true },
    plain = { normal: true, holo: false };
  const prints = packedPrints(new Map([['sv05-163', holo], ['sv05-7', plain], ['base1-4', holo]])); // prettier-ignore
  assert.equal(prints.length, 2);
  const { cameoPrints } = readCameos({ builtAt: 'x', pokemon: {}, prints });
  assert.deepEqual([cameoPrints.get('sv05-163'), cameoPrints.get('base1-4'), cameoPrints.get('sv05-7')], [holo, holo, plain]);
  assert.equal(readCameos({ builtAt: 'x', pokemon: {} }).cameoPrints.size, 0, 'a file from before has none');
});
