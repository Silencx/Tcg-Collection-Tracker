// Two open tabs on one localStorage, with the real state.js: a second import of the module
// under another query string is a second tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHKSTORE, CHKPRINTSTORE, LASTPLACESTORE, TMSCACHESTORE, TMSSTORE, TMSOWNEDSTORE, SETCHKSTORE } from '../js/config.js';
import { binderCount } from '../js/ui/binder-model.js';
import { copyTicks, mergeTicks, revertTicks, ticksChanged } from '../js/ticks-model.js';

const store = new Map();
let room = Infinity;
globalThis.localStorage = new Proxy(
  {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => {
      const used = [...store].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0);
      if (used + v.length > room) throw new Error('quota');
      store.set(k, String(v));
    },
    removeItem: k => {
      store.delete(k);
    },
  },
  { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
);
const events = [];
const heard = [];
globalThis.window = {
  addEventListener: (type, fn) => {
    if (type === 'storage') heard.push(fn);
  },
};
globalThis.CustomEvent = class {
  constructor(type) {
    this.type = type;
  }
};
globalThis.document = { dispatchEvent: e => events.push(e.type), addEventListener() {}, getElementById: () => ({}) };

let n = 0;
const openTab = () => import(`../js/state.js?tab=${++n}`);
const stored = (key = CHKSTORE) => JSON.parse(store.get(key)).sort();
const tick = (tab, ...ids) => {
  ids.forEach(id => tab.state.checked.add(id));
  tab.saveChk();
  tab.flushAll();
};

test('mergeTicks applies only what this tab added and removed', () => {
  assert.deepEqual([...mergeTicks(['a', 'b', 'x'], new Set(['a', 'b']), new Set(['b', 'c']))], ['b', 'x', 'c']);
});

test('a tick in an older tab keeps the ticks another tab made meanwhile', async () => {
  store.clear();
  store.set(CHKSTORE, '["a"]');
  const one = await openTab(),
    two = await openTab();
  tick(two, 'b', 'c');
  events.length = 0;
  tick(one, 'd');
  assert.deepEqual(stored(), ['a', 'b', 'c', 'd']);
  assert.deepEqual([...one.state.checked].sort(), ['a', 'b', 'c', 'd']);
  assert.ok(events.includes('tcg:ticks-synced'), 'the page is told to repaint');
});

test('an untick in one tab is not undone by the other', async () => {
  store.clear();
  store.set(CHKSTORE, '["a","b"]');
  const one = await openTab(),
    two = await openTab();
  two.state.checked.delete('a');
  two.saveChk();
  two.flushAll();
  tick(one, 'c');
  assert.deepEqual(stored(), ['b', 'c']);
});

test('undoing a bulk tick keeps what another tab ticked after it', async () => {
  store.clear();
  store.set(CHKSTORE, '["a"]');
  const one = await openTab(),
    two = await openTab();
  const book = {
    get cards() {
      return one.state.checked;
    },
    get prints() {
      return one.state.msPrints;
    },
  };
  const before = copyTicks(book);
  tick(one, 'b', 'c');
  const change = ticksChanged(before, book);
  tick(two, 'other');
  revertTicks(book, change);
  one.saveChk();
  one.flushAll();
  assert.deepEqual(stored(), ['a', 'other']);
});

test("a storage event brings the other tab's list in, and keeps an unsaved tick", async () => {
  store.clear();
  store.set(CHKSTORE, '["a","b"]');
  heard.length = 0;
  const one = await openTab();
  one.state.checked.add('mine');
  one.saveChk();
  store.set(CHKSTORE, '["b","c"]');
  heard[0](
    Object.fromEntries([
      ['key', CHKSTORE],
      ['newValue', '["b","c"]'],
    ]),
  );
  assert.deepEqual([...one.state.checked].sort(), ['b', 'c', 'mine']);
  one.flushAll();
  assert.deepEqual(stored(), ['b', 'c', 'mine']);
});

test('a list that vanished from storage is written back whole', async () => {
  store.clear();
  store.set(CHKSTORE, '["a"]');
  const one = await openTab();
  store.clear();
  tick(one, 'b');
  assert.deepEqual(stored(), ['a', 'b']);
});

test('damaged text is kept beside the list, and reported', async () => {
  store.clear();
  store.set(CHKSTORE, '["a","b');
  const one = await openTab();
  assert.ok(one.damagedLists.has(CHKSTORE));
  tick(one, 'c');
  assert.equal(store.get(`${CHKSTORE}_bad`), '["a","b');
  assert.deepEqual(stored(), ['c']);
});

test('ticks push the caches out when space runs out', async () => {
  store.clear();
  store.set('tcgData_v24', 'x'.repeat(400));
  store.set(TMSCACHESTORE, 'x'.repeat(400));
  const one = await openTab();
  room = 850;
  one.state.msPrints.add('a#holo');
  one.saveMsPrints();
  tick(one, 'a', 'y'.repeat(100));
  room = Infinity;
  assert.equal(stored().length, 2);
  assert.deepEqual(stored(CHKPRINTSTORE), ['a#holo']);
  assert.equal(store.has('tcgData_v24'), false);
});

test('the last place is where THIS tab ticked, and the next page starts with the newest', async () => {
  store.clear();
  const one = await openTab(),
    two = await openTab();
  one.rememberPlace({ mode: 'master' });
  two.rememberPlace({ mode: 'tms' });
  heard.forEach(fn => fn({ key: CHKSTORE, newValue: '["b"]' }));
  assert.deepEqual(one.state.lastPlaces, [{ mode: 'master' }]);
  assert.deepEqual((await openTab()).state.lastPlaces, [{ mode: 'tms' }]);
});

test('the place Home chose itself never replaces a tick from another tab', async () => {
  store.clear();
  const one = await openTab(),
    two = await openTab();
  one.settlePlace({ mode: 'master' });
  assert.deepEqual(JSON.parse(store.get(LASTPLACESTORE)), [{ mode: 'master' }]);
  one.rememberPlace({ mode: 'tms' });
  two.settlePlace({ mode: 'master' });
  assert.deepEqual(JSON.parse(store.get(LASTPLACESTORE))[0], { mode: 'tms' });
});

const binderOf = ({ state }) => ({
  cards: state.tmsIncluded,
  prints: state.tmsPrints,
  owned: { cards: state.tmsOwned, prints: state.tmsOwnedPrints },
});

test('a card taken out of My binder in one tab while another ticks it is not counted', async () => {
  store.clear();
  store.set(TMSSTORE, '["a","b"]');
  store.set(TMSOWNEDSTORE, '[]');
  const one = await openTab(),
    two = await openTab();
  two.state.tmsOwned.add('a');
  two.saveTmsOwned();
  two.flushAll();
  one.state.tmsIncluded.delete('a');
  one.saveTms();
  one.flushAll();
  assert.deepEqual(binderCount(binderOf(await openTab()), false), { owned: 0, total: 1 });
});

test('a damaged list of chosen cards leaves the owned marks in storage', async () => {
  store.clear();
  store.set(TMSSTORE, '["a","b');
  store.set(TMSOWNEDSTORE, '["a"]');
  const one = await openTab();
  assert.ok(one.damagedLists.has(TMSSTORE));
  one.flushAll();
  assert.deepEqual(stored(TMSOWNEDSTORE), ['a']);
});

test('earlier binder ticks are chosen, never owned, until you say so', async () => {
  store.clear();
  store.set(TMSSTORE, '["a","b"]');
  const one = await openTab();
  assert.equal(one.state.tmsOwned.size, 0);
  assert.equal(one.tmsOwnedKnown(), false);
  one.flushAll();
  assert.equal(store.has(TMSOWNEDSTORE), false, 'the notice shows on the next visit too');
  one.settleTmsOwned();
  assert.equal(one.tmsOwnedKnown(), true);
  assert.deepEqual(stored(TMSOWNEDSTORE), []);
});

test('ticks in My binder leave Master sets and Sets alone, and the reverse', async () => {
  store.clear();
  store.set(CHKSTORE, '["m"]');
  store.set(SETCHKSTORE, '["s"]');
  store.set(TMSSTORE, '["a","m","s"]');
  store.set(TMSOWNEDSTORE, '[]');
  const one = await openTab();
  one.state.tmsOwned.add('a');
  one.saveTmsOwned();
  one.flushAll();
  assert.deepEqual([stored(), stored(SETCHKSTORE)], [['m'], ['s']]);
  tick(one, 'a', 's');
  assert.deepEqual([stored(TMSOWNEDSTORE), stored(SETCHKSTORE)], [['a'], ['s']]);
});
