// Several binders, with the real state.js: each keeps its own cards and ticks, and the first one
// the storage it always had.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CHKSTORE, TMSSTORE, TMSPRINTSTORE, TMSOWNEDSTORE, TMSOWNEDPRINTSTORE } from '../js/config.js';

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

const { binderIds, binderName } = await import('../js/binders.js');
let n = 0;
const openTab = () => import(`../js/state.js?binder=${++n}`);
const stored = key => (store.has(key) ? JSON.parse(store.get(key)) : null);
const OLD = {
  [CHKSTORE]: '["EN_m-1"]',
  [TMSSTORE]: '["EN_a-1","EN_a-2"]',
  [TMSPRINTSTORE]: '["EN_a-1#holo"]',
  [TMSOWNEDSTORE]: '["EN_a-1"]',
  [TMSOWNEDPRINTSTORE]: '["EN_a-1#holo"]',
};
const setUp = () => Object.entries(OLD).forEach(([k, v]) => store.set(k, v));
const listsOf = tab => [[...tab.state.tmsIncluded], [...tab.state.tmsOwned], [...tab.state.tmsPrints], [...tab.state.tmsOwnedPrints]];

beforeEach(() => {
  store.clear();
  heard = [];
  events = [];
});

test('the binder you had is the first one, and not one stored byte of it changes', async () => {
  setUp();
  const tab = await openTab();
  assert.deepEqual([binderIds(), binderName('main')], [['main'], 'My binder']);
  assert.deepEqual(listsOf(tab), [['EN_a-1', 'EN_a-2'], ['EN_a-1'], ['EN_a-1#holo'], ['EN_a-1#holo']]);
  const id = tab.addBinder({ name: 'Trade' });
  tab.openBinder(id);
  tab.flushAll();
  tab.openBinder('main');
  tab.flushAll();
  for (const [k, v] of Object.entries(OLD)) assert.equal(store.get(k), v, k);
});

test('what you choose and tick lands in the open binder, and in no other list', async () => {
  setUp();
  const tab = await openTab();
  const id = tab.addBinder({ name: 'Trade' });
  tab.state.tmsOwned.add('EN_a-2');
  tab.saveTmsOwned(); // still waiting to be written when another binder opens
  tab.openBinder(id);
  assert.deepEqual(listsOf(tab), [[], [], [], []]);
  assert.equal(tab.tmsOwnedKnown(), true, 'a new binder has no ticks from before to explain');
  tab.state.tmsIncluded.add('EN_a-1').add('EN_b-1');
  tab.state.tmsOwned.add('EN_b-1');
  tab.saveTms();
  tab.saveTmsOwned();
  tab.flushAll();
  assert.deepEqual(
    [stored(TMSSTORE), stored(TMSOWNEDSTORE)],
    [
      ['EN_a-1', 'EN_a-2'],
      ['EN_a-1', 'EN_a-2'],
    ],
  );
  assert.deepEqual([stored(`tcgBinderPick_${id}`), stored(`tcgBinderChk_${id}`)], [['EN_a-1', 'EN_b-1'], ['EN_b-1']]);
  assert.deepEqual(stored(CHKSTORE), ['EN_m-1']);
});

test('a change in a binder that is not open leaves the open one alone', async () => {
  setUp();
  const tab = await openTab();
  const id = tab.addBinder({ name: 'Trade' });
  tab.binderTicks(id).cards.add('EN_b-1');
  tab.saveTms(id);
  tab.flushAll();
  assert.deepEqual([stored(`tcgBinderPick_${id}`), [...tab.state.tmsIncluded]], [['EN_b-1'], ['EN_a-1', 'EN_a-2']]);
  assert.ok(tab.chosenAnywhere.has('EN_b-1') && tab.chosenAnywhere.has('EN_a-1') && !tab.chosenAnywhere.has('EN_c-1'));
});

test('a deleted binder takes its lists with it, and undo brings all four back', async () => {
  setUp();
  const tab = await openTab();
  const id = tab.addBinder({ name: 'Trade' });
  tab.openBinder(id);
  tab.state.bdOpen = true;
  tab.state.tmsIncluded.add('EN_b-1').add('EN_b-2');
  tab.state.tmsPrints.add('EN_b-1#holo');
  tab.state.tmsOwned.add('EN_b-1');
  tab.state.tmsOwnedPrints.add('EN_b-1#holo');
  const all = listsOf(tab);
  tab.saveTms();
  tab.saveTmsOwned();
  const was = tab.deleteBinder(id); // before anything was written
  tab.flushAll();
  assert.deepEqual(
    [...store.keys()].filter(k => k.startsWith('tcgBinder')),
    [],
  );
  assert.deepEqual([tab.state.bdId, tab.state.bdOpen, tab.state.tmsIncluded.size], ['main', false, 2]);
  const back = tab.restoreBinder(was);
  tab.openBinder(back);
  assert.deepEqual(listsOf(tab), all);
  assert.deepEqual(stored(`tcgBinderChk_${back}`), ['EN_b-1']);
  assert.equal(binderName(back), 'Trade');
});

test('the only binder can go too; the next one starts empty in its place, and undo still works', async () => {
  setUp();
  const tab = await openTab();
  const was = tab.deleteBinder('main');
  assert.deepEqual([binderIds(), store.has(TMSSTORE), stored(CHKSTORE)], [[], false, ['EN_m-1']]);
  assert.equal(tab.addBinder({}), 'main');
  assert.deepEqual([binderName('main'), listsOf(tab)], ['My binder', [[], [], [], []]]);
  const back = tab.restoreBinder(was);
  assert.notEqual(back, 'main');
  assert.deepEqual([...tab.binderTicks(back).owned.cards], ['EN_a-1']);
});

test('undoing the deletion of a binder that was never told what you have keeps its question', async () => {
  store.set(TMSSTORE, '["EN_a-1"]');
  const tab = await openTab();
  tab.restoreBinder(tab.deleteBinder('main'));
  assert.deepEqual([tab.tmsOwnedKnown('main'), store.has(TMSOWNEDSTORE), stored(TMSSTORE)], [false, false, ['EN_a-1']]);
});

test('two tabs: each on its own binder, a new name arrives, and a deleted one closes', async () => {
  setUp();
  const one = await openTab();
  const id = one.addBinder({ name: 'Trade' });
  const two = await openTab();
  two.openBinder(id);
  two.state.bdOpen = true;
  one.state.tmsIncluded.add('EN_one-1');
  one.saveTms();
  two.state.tmsIncluded.add('EN_two-1');
  two.saveTms();
  one.flushAll();
  two.flushAll();
  assert.deepEqual([stored(TMSSTORE).at(-1), stored(`tcgBinderPick_${id}`)], ['EN_one-1', ['EN_two-1']]);

  one.nameBinder(id, 'Swaps');
  heard[1]({ key: `tcgBinder_${id}`, newValue: store.get(`tcgBinder_${id}`) });
  assert.deepEqual([events.at(-1).detail, two.state.bdOpen], [{ id, what: 'name' }, true]);

  two.state.tmsIncluded.add('EN_two-2');
  two.saveTms();
  one.deleteBinder(id);
  heard[1]({ key: `tcgBinder_${id}`, newValue: null });
  two.flushAll();
  assert.deepEqual([two.state.bdId, two.state.bdOpen], ['main', false]);
  assert.equal(store.has(`tcgBinderPick_${id}`), false, 'its last card does not bring it back');

  one.deleteBinder('main');
  heard[1]({ key: TMSSTORE, newValue: null });
  two.flushAll();
  assert.deepEqual([binderIds(), two.state.tmsIncluded.size], [[], 0]);
});
