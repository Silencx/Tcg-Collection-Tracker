// Several Master sets, with the real state.js: each keeps its own ticks, and the first one the
// storage it always had.
import { dexFinder } from '../js/api/match-model.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CHKSTORE, CHKPRINTSTORE, POKESTORE, FILTERSTORE } from '../js/config.js';
import {
  ORDERS,
  byOf,
  hasLook,
  inNumberOrder,
  isFlat,
  msetName,
  madeOf,
  orderOf,
  readMset,
  sameContents,
  sortCards,
} from '../js/ui/mset-model.js';

const store = new Map();
globalThis.localStorage = new Proxy(
  { getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: k => void store.delete(k) },
  { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
);
let heard = [];
let events = [];
globalThis.window = { addEventListener: (type, fn) => type === 'storage' && heard.push(fn) };
globalThis.CustomEvent = class {
  constructor(type, init) {
    Object.assign(this, { type, detail: init?.detail });
  }
};
globalThis.document = { dispatchEvent: e => events.push(e), addEventListener() {}, getElementById: () => null };

const { msetIds } = await import('../js/msets.js');
let n = 0;
const openTab = () => import(`../js/state.js?mset=${++n}`);
const stored = key => (store.has(key) ? JSON.parse(store.get(key)) : null);
const OLD = { [CHKSTORE]: '["EN_a-1","EN_a-2"]', [CHKPRINTSTORE]: '["EN_a-1#holo"]', [POKESTORE]: '["Mew"]', [FILTERSTORE]: '["EN","DE"]' };
const CLAY = { name: 'Clay', pokes: [], parts: [['artist', 'Yuka Morii']], langs: ['EN'] };

beforeEach(() => {
  store.clear();
  heard = [];
  events = [];
});

test('what was there before is the first set, and not one stored byte of it changes', async () => {
  Object.entries(OLD).forEach(([k, v]) => store.set(k, v));
  const tab = await openTab();
  assert.deepEqual(msetIds(), ['main']);
  assert.deepEqual(
    [[...tab.state.checked], tab.state.pokemonList, [...tab.state.activeLangs]],
    [['EN_a-1', 'EN_a-2'], ['Mew'], ['EN', 'DE']],
  );
  const id = tab.addMset(CLAY);
  tab.openMset(id);
  tab.flushAll();
  tab.openMset('main');
  tab.flushAll();
  for (const [k, v] of Object.entries(OLD)) assert.equal(store.get(k), v, k);
});

test('a tick lands in the set that is open, and in no other', async () => {
  Object.entries(OLD).forEach(([k, v]) => store.set(k, v));
  const tab = await openTab();
  const id = tab.addMset(CLAY);
  tab.state.checked.add('EN_mine-1');
  tab.saveChk(); // still waiting to be written when another set opens
  tab.openMset(id);
  assert.equal(tab.state.checked.size, 0);
  tab.state.checked.add('EN_b-1');
  tab.saveChk();
  tab.flushAll();
  assert.deepEqual(stored(CHKSTORE), ['EN_a-1', 'EN_a-2', 'EN_mine-1']);
  assert.deepEqual(stored(`tcgMsetChk_${id}`), ['EN_b-1']);
  assert.deepEqual(tab.state.msParts, CLAY.parts);
});

test('changing one set leaves the others alone, open or not', async () => {
  Object.entries(OLD).forEach(([k, v]) => store.set(k, v));
  const tab = await openTab();
  const id = tab.addMset(CLAY);
  tab.changeMset(id, { pokes: ['Pikachu'], langs: ['FR'] });
  assert.deepEqual([tab.state.pokemonList, [...tab.state.activeLangs]], [['Mew'], ['EN', 'DE']]);
  assert.deepEqual([tab.msetOf(id).pokes, tab.msetOf(id).langs, tab.msetOf(id).name], [['Pikachu'], ['FR'], 'Clay']);
  tab.changeMset('main', { name: 'Mine', parts: [['word', 'Rocket']] });
  assert.equal(store.get(POKESTORE), '["Mew"]');
  assert.deepEqual([tab.state.msName, tab.state.msParts], ['Mine', [['word', 'Rocket']]]);
});

test('a deleted set takes its ticks with it, and undo brings both back', async () => {
  Object.entries(OLD).forEach(([k, v]) => store.set(k, v));
  const tab = await openTab();
  const id = tab.addMset(CLAY);
  tab.openMset(id);
  tab.state.checked.add('EN_b-1');
  tab.state.msPrints.add('EN_b-1#holo');
  tab.saveChk();
  tab.saveMsPrints();
  const was = tab.deleteMset(id); // before the ticks were written
  tab.flushAll();
  assert.deepEqual(
    [...store.keys()].filter(k => k.startsWith('tcgMset')),
    [],
  );
  assert.deepEqual([tab.state.msId, [...tab.state.checked]], ['main', ['EN_a-1', 'EN_a-2']]);
  const back = tab.restoreMset(was);
  assert.deepEqual([stored(`tcgMsetChk_${back}`), stored(`tcgMsetPrints_${back}`)], [['EN_b-1'], ['EN_b-1#holo']]);
  assert.equal(tab.msetOf(back).name, 'Clay');
});

test('the first set can go too, and comes back with its Pokémon', async () => {
  Object.entries(OLD).forEach(([k, v]) => store.set(k, v));
  const tab = await openTab();
  const id = tab.addMset(CLAY);
  const was = tab.deleteMset('main');
  assert.deepEqual([msetIds(), tab.state.msId, store.has(CHKSTORE)], [[id], id, false]);
  const back = tab.restoreMset(was);
  assert.deepEqual([tab.msetOf(back).pokes, [...tab.msetTicks(back).cards]], [['Mew'], ['EN_a-1', 'EN_a-2']]);
  assert.equal(tab.state.checked.size, 0, 'the open set is still the other one');
});

test('two tabs with another set open each keep their own, and one that is deleted elsewhere closes', async () => {
  Object.entries(OLD).forEach(([k, v]) => store.set(k, v));
  const one = await openTab();
  const id = one.addMset(CLAY);
  const two = await openTab();
  one.state.checked.add('EN_one-1');
  one.saveChk();
  two.openMset(id);
  two.state.msOpen = true;
  two.state.checked.add('EN_two-1');
  two.saveChk();
  one.flushAll();
  two.flushAll();
  assert.deepEqual(stored(CHKSTORE), ['EN_a-1', 'EN_a-2', 'EN_one-1']);
  assert.deepEqual(stored(`tcgMsetChk_${id}`), ['EN_two-1']);

  two.state.checked.add('EN_two-2');
  two.saveChk();
  one.deleteMset(id);
  heard[1]({ key: `tcgMset_${id}`, newValue: null });
  two.flushAll();
  assert.deepEqual([two.state.msId, two.state.msOpen], ['main', false]);
  assert.equal(store.has(`tcgMsetChk_${id}`), false, 'its last tick does not bring it back');
  assert.equal(events.at(-1).detail.what, 'gone');
});

test('nobody has made a set yet: the first one made gets the place the only one had', async () => {
  const tab = await openTab();
  assert.deepEqual(msetIds(), []);
  assert.equal(tab.addMset({ pokes: ['Pikachu'], langs: ['EN'] }), 'main');
  assert.equal(store.get(POKESTORE), '["Pikachu"]');
  assert.deepEqual(tab.state.pokemonList, ['Pikachu']);
});

test('a set without a name is called after what is in it', () => {
  const set = readMset({ pokes: ['Seedot', 'Mew'], parts: [['artist', 'Yuka Morii'], ['word', 'Rocket']] }); // prettier-ignore
  assert.equal(msetName(set), 'Seedot, Mew, Yuka Morii and 1 more');
  assert.equal(msetName({ ...set, name: 'Mine' }), 'Mine');
  assert.equal(madeOf(readMset({ parts: [['word', 'Rocket']] })), '“Rocket” cards');
  assert.ok(sameContents(set, { ...set, pokes: ['Mew', 'Seedot'], name: 'x' }));
  assert.ok(!sameContents(set, { ...set, parts: [] }));
});

test('each set has its own order, and one that never chose keeps the old choice for all sets', async () => {
  store.set('tcgMsetOrder_v1', 'picture');
  const tab = await openTab();
  const id = tab.addMset(CLAY);
  tab.openMset(id);
  assert.equal(tab.state.msOrder, 'look');
  tab.changeMset(id, { order: 'old' });
  assert.equal(tab.state.msOrder, 'old');
  tab.changeMset(id, { langs: ['DE'] }); // another change leaves it
  assert.equal((await openTab()).msetOf(id).order, 'old');
  tab.openMset(tab.addMset({ ...CLAY, name: 'Other' }));
  assert.equal(tab.state.msOrder, 'look');
  assert.equal(readMset({ order: 'random' }).order, '');
});

test('the same pictures can stand together in every order, and "look" from before still reads', () => {
  for (const order of ORDERS) {
    assert.equal(orderOf(byOf(order), hasLook(order)), order);
    assert.equal(readMset({ order }).order, order);
  }
  assert.deepEqual([byOf('look'), hasLook('look'), isFlat('look')], ['new', true, true]);
  assert.deepEqual([orderOf('name-', true), byOf('look:name-'), isFlat('new')], ['look:name-', 'name-', false]);
});

test('by name the numbers decide, and by number the names', () => {
  const card = (name, num, date = 1) => ({ name, num, date });
  const cards = [
    card('Pikachu', '58', 1),
    card('Mew', '151'),
    card('Pikachu', '5'),
    card('Abra', ''),
    card('Mew', '58'),
    card('Pikachu', '58', 9),
    card('Mew', 'TG05'),
  ];
  const show = order => sortCards(cards, order).map(c => `${c.name} ${c.num} ${c.date}`);
  assert.deepEqual(show('name'), ['Abra  1', 'Mew 58 1', 'Mew 151 1', 'Mew TG05 1', 'Pikachu 5 1', 'Pikachu 58 9', 'Pikachu 58 1']);
  assert.deepEqual(show('number'), ['Pikachu 5 1', 'Mew 58 1', 'Pikachu 58 9', 'Pikachu 58 1', 'Mew 151 1', 'Mew TG05 1', 'Abra  1']);
  // Turned around, a card without a number is still last, and two of one number stay by name.
  assert.deepEqual(show('number-'), ['Mew TG05 1', 'Mew 151 1', 'Mew 58 1', 'Pikachu 58 9', 'Pikachu 58 1', 'Pikachu 5 1', 'Abra  1']);
  assert.deepEqual(show('name-').slice(0, 2), ['Pikachu 5 1', 'Pikachu 58 9']);
});

test('by Pokédex number, newest first, and a card without a Pokémon last both ways', () => {
  const dexOf = dexFinder(
    [
      { name: 'Mew', dex: 151 },
      { name: 'Mewtwo', dex: 150 },
      { name: 'Seedot', dex: 273 },
      { name: 'Nuzleaf', dex: 274 },
    ],
    { Mew: 'ミュウ', Mewtwo: 'ミュウツー', Nuzleaf: 'Blanas' },
  );
  assert.deepEqual(
    ['Mew ex', "Team Rocket's Mewtwo", 'Seedot & Nuzleaf-GX', 'ミュウツーex', 'Blanas', 'Rare Candy', undefined].map(dexOf),
    [151, 150, 273, 150, 274, null, null],
  );
  const cards = [
    { name: 'Rare Candy', num: '1', date: 1, dex: null },
    { name: 'Seedot', num: '2', date: 1, dex: 273 },
    { name: "Forina's Seedot", num: '3', date: 9, dex: 273 },
    { name: 'Mew', num: '4', date: 1, dex: 151 },
  ];
  const show = order =>
    sortCards(cards, order)
      .map(c => c.num)
      .join('');
  assert.equal(show('dex'), '4321');
  assert.equal(show('dex-'), '3241');
});

test('by price, a card without one is last both ways', () => {
  const cards = [
    { name: 'A', num: '1', price: 2 },
    { name: 'B', num: '2', price: null },
    { name: 'C', num: '3', price: 0.5 },
    { name: 'D', num: '4', price: 2 },
  ];
  const show = order =>
    sortCards(cards, order)
      .map(c => c.name)
      .join('');
  assert.equal(show('price'), 'CADB');
  assert.equal(show('price-'), 'ADCB');
});

test('the cards of one set are in number order, those without a number last', () => {
  const show = nums =>
    inNumberOrder(
      nums.map(num => ({ num })),
      c => c.num,
    ).map(c => c.num);
  assert.deepEqual(show(['014', '015', '013']), ['013', '014', '015']);
  assert.deepEqual(show(['100', '', '9', 'TG01', '10a', '10']), ['9', '10', '10a', '100', 'TG01', '']);
});
