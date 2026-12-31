// What a click, a right click and a key do to a tile, and bulk ticks: ui/tile.js, which
// all three modes use. The elements are small stand-ins with only what those paths touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// The tip about opening a card was read: it needs a page to stand on.
globalThis.localStorage = { getItem: k => (k.endsWith('Tip_v1') ? '1' : null), setItem() {}, removeItem() {} };
const { isWhole, onTiles, tickTiles } = await import('../js/ui/tile.js');
const { state } = await import('../js/state.js');
const { applyCard, applyPrint, clearsPrints, printId } = await import('../js/ui/prints-model.js');
const { copyTicks, revertTicks, ticksChanged } = await import('../js/ticks-model.js');
globalThis.window = { matchMedia: () => ({ matches: false }) };
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });

const KEYS = { a: ['normal', 'reverse'], b: [], one: [] };
const newBook = () => ({ cards: new Set(), prints: new Set(), keysOf: id => KEYS[id] || [], on: 'done' });
const cardTile = id => ({ dataset: { id }, isConnected: true });
const stackTile = id => ({ dataset: { id, versions: 'stack' }, isConnected: true });
const rowTile = id => ({ dataset: { id, versions: 'rows' }, isConnected: true });
const printTile = (card, print) => ({ dataset: { id: printId(card, print), card, print }, isConnected: true });
const stored = book => [[...book.cards].sort(), [...book.prints].sort()];

/** A container with one tile, and the events a browser sends for each gesture. */
function setup(tile) {
  const book = newBook(),
    handlers = {},
    opened = [],
    undos = []; // what the undo bar would offer
  const container = { addEventListener: (type, fn) => (handlers[type] = fn), contains: () => true };
  onTiles(container, '.card', {
    book,
    // As the pages do it: unticking a card with versions goes through the undo bar.
    toggle(t, id, key, off) {
      const before = copyTicks(book),
        undoable = !key && clearsPrints(book.cards, book.prints, id);
      if (key) applyPrint(book.cards, book.prints, id, key, !off && !book.prints.has(printId(id, key)), book.keysOf(id));
      else applyCard(book.cards, book.prints, id, !off && !book.cards.has(id));
      if (undoable) undos.push(ticksChanged(before, book));
    },
    versionsOf: id => ({ prints: KEYS[id].map(k => ({ ['key']: k, label: k })), sole: id === 'one' ? { label: 'Holo' } : null }),
    preview: (id, print, ticks) => opened.push({ id, print, ticks }),
  });
  // `on`: the part of the tile under the mouse, by its class.
  const target = (on, dataset = {}) => ({
    dataset,
    closest: sel => (sel === '.card' ? tile : on && sel.split(', ').includes(on) ? { dataset } : null),
    matches: sel => sel === '.card' && !on,
  });
  const send = (type, t, more) => handlers[type]({ target: t, preventDefault() {}, ...more });
  const click = (on, dataset) => send('click', target(on, dataset), { detail: 1 });
  return {
    book,
    opened,
    undo: () => revertTicks(book, undos.pop()),
    undos,
    click,
    twice(on, dataset) {
      click(on, dataset);
      send('click', target(on, dataset), { detail: 2 });
      handlers.dblclick?.({ target: target(on, dataset) });
    },
    rightClick: more => send('contextmenu', target(), { button: 2, pointerType: 'mouse', ...more }),
    menuKey: () => send('contextmenu', target(), { button: 0, pointerType: '', shiftKey: true }),
    press: (name, on) => send('keydown', target(on, on ? {} : tile.dataset), { ['key']: name }),
  };
}

// ── what each view does ───────────────────────────────────────────────────────
test('Just the card: a click ticks the card, a second one unticks it, and none opens it', () => {
  const s = setup(cardTile('a'));
  s.click();
  assert.deepEqual(stored(s.book), [['a'], []], 'no version is guessed');
  s.click();
  assert.deepEqual(stored(s.book), [[], []]);
  assert.equal(s.opened.length, 0);
});

test('two quick clicks are two clicks: a tick and an untick', () => {
  for (const tile of [cardTile('a'), printTile('a', 'reverse')]) {
    const s = setup(tile);
    s.twice();
    assert.deepEqual(stored(s.book), [[], []]);
    assert.equal(s.opened.length, 0);
  }
});

test('Stacked: a click opens every card, also one with one version, without known versions, or owned', () => {
  for (const id of ['a', 'one', 'b'])
    for (const owned of [false, true]) {
      const s = setup(stackTile(id));
      if (owned) s.book.cards.add(id);
      const before = stored(s.book);
      s.click();
      assert.equal(s.opened.length, 1);
      assert.deepEqual(stored(s.book), before, 'and ticks nothing');
    }
});

test('Split: a click ticks that version, and opening it is about that version', () => {
  const s = setup(printTile('a', 'reverse'));
  s.click();
  assert.deepEqual(stored(s.book), [['a'], ['a#reverse']], 'owning a version is owning the card');
  s.rightClick();
  assert.deepEqual([s.opened[0].id, s.opened[0].print], ['a', 'reverse']);
  s.click();
  assert.deepEqual(stored(s.book), [[], []]);
});

test('the list: a line ticks its own version, and the rest of the row opens the card', () => {
  const s = setup(rowTile('a'));
  s.click('.prow', { ['key']: 'reverse' });
  assert.deepEqual(stored(s.book), [['a'], ['a#reverse']]);
  s.click();
  assert.equal(s.opened.length, 1);
  const plain = setup(rowTile('b'));
  plain.click('.prow');
  assert.deepEqual(stored(plain.book), [['b'], []]);
});

test('right click, the menu key and the button each open the card once, in every view, and tick nothing', () => {
  for (const tile of [cardTile('a'), stackTile('a'), printTile('a', 'normal'), rowTile('a')])
    for (const how of ['rightClick', 'menuKey']) {
      const s = setup(tile);
      s[how]();
      assert.equal(s.opened.length, 1);
      assert.deepEqual(stored(s.book), [[], []]);
    }
  const s = setup(cardTile('a'));
  s.click('.preview-btn');
  assert.equal(s.opened.length, 1);
  assert.equal(s.book.cards.size, 0);
  s.rightClick({ shiftKey: true });
  assert.equal(s.opened.length, 1, 'Shift and the right button: the menu of the browser');
});

test('Space and Enter do what a click does, but not from a button on the tile', () => {
  const s = setup(cardTile('b'));
  s.press(' ');
  assert.ok(s.book.cards.has('b'));
  s.press('Enter');
  assert.ok(!s.book.cards.has('b'));
  s.press(' ', '.preview-btn');
  s.press('Tab');
  assert.equal(s.book.cards.size, 0);
  const stack = setup(stackTile('b'));
  stack.press('Enter');
  assert.equal(stack.opened.length, 1);
});

// ── the open card ─────────────────────────────────────────────────────────────
test('in the open card a version ticks the card, and the last one unticks it', () => {
  const s = setup(cardTile('a'));
  s.rightClick();
  const { ticks } = s.opened[0];
  ticks.toggle('reverse');
  assert.deepEqual(stored(s.book), [['a'], ['a#reverse']]);
  assert.equal(ticks.isOn('reverse'), true);
  assert.equal(ticks.owned(), true);
  ticks.toggle('reverse');
  assert.deepEqual(stored(s.book), [[], []]);
});

test('a card with one version, or none that is known, can be ticked there too', () => {
  for (const id of ['one', 'b']) {
    const s = setup(stackTile(id));
    s.click();
    const { ticks } = s.opened[0];
    assert.equal(ticks.prints.length, 0);
    ticks.toggle(null);
    assert.deepEqual(stored(s.book), [[id], []]);
    ticks.toggle(null, true);
    assert.deepEqual(stored(s.book), [[], []]);
  }
});

// ── unticking ─────────────────────────────────────────────────────────────────
test('unticking a card clears its versions, ticking it again starts without, and undo has them back', () => {
  const s = setup(cardTile('a'));
  s.book.cards.add('a').add('b');
  s.book.prints.add('a#normal').add('a#reverse');
  s.click();
  assert.deepEqual(stored(s.book), [['b'], []]);
  assert.equal(s.undos.length, 1);
  s.undo();
  assert.deepEqual(stored(s.book), [
    ['a', 'b'],
    ['a#normal', 'a#reverse'],
  ]);
  s.click();
  s.click();
  assert.deepEqual(stored(s.book), [['a', 'b'], []], 'ticked again without versions');
  s.undo();
  assert.deepEqual(stored(s.book), [
    ['a', 'b'],
    ['a#normal', 'a#reverse'],
  ]);
});

test('unticking a card without versions offers no undo: the next click is one', () => {
  const s = setup(cardTile('a'));
  s.twice();
  assert.equal(s.undos.length, 0);
});

// ── Tick all ──────────────────────────────────────────────────────────────────
const tickAll = (book, tiles, on = true, about = null) => {
  const before = copyTicks(book);
  tickTiles(tiles, on, book, about);
  return ticksChanged(before, book);
};

test('Tick all: every version in Stacked and Split alike, only the cards in Just the card; undo has all back', () => {
  const start = () => Object.assign(newBook(), { cards: new Set(['a']), prints: new Set(['a#normal']) });
  const all = [
    ['a', 'b'],
    ['a#normal', 'a#reverse'],
  ];
  for (const [view, tiles, want] of [
    ['off', [cardTile('a'), cardTile('b')], [['a', 'b'], ['a#normal']]],
    ['chips', [stackTile('a'), stackTile('b')], all],
    ['tiles', [printTile('a', 'normal'), printTile('a', 'reverse'), cardTile('b')], all],
  ]) {
    state.printView = view;
    const book = start();
    const change = tickAll(book, tiles);
    assert.deepEqual(stored(book), want, view);
    assert.ok(
      tiles.every(t => isWhole(t, book)),
      'nothing left to tick',
    );
    revertTicks(book, change);
    assert.deepEqual(stored(book), stored(start()), view);
  }
  state.printView = 'off';
});

test('Untick all takes the versions along, and undo has them back', () => {
  state.printView = 'chips';
  const book = newBook();
  tickAll(book, [stackTile('a'), stackTile('b')]);
  const change = tickAll(book, [stackTile('a')], false);
  assert.deepEqual(stored(book), [['b'], []]);
  revertTicks(book, change);
  assert.deepEqual(stored(book), [
    ['a', 'b'],
    ['a#normal', 'a#reverse'],
  ]);
  state.printView = 'off';
});

test('with versions chosen in Filters, Tick all is about those only', () => {
  state.printView = 'chips';
  const book = newBook(),
    tile = stackTile('a'),
    about = () => ['reverse'];
  tickAll(book, [tile], true, about);
  assert.deepEqual(stored(book), [['a'], ['a#reverse']]);
  assert.equal(isWhole(tile, book, about), true);
  assert.equal(isWhole(tile, book), false);
  book.prints.add('a#normal');
  tickAll(book, [tile], false, about);
  assert.deepEqual(stored(book), [['a'], ['a#normal']]);
  state.printView = 'off';
});

test('a card owned without a version is not whole where versions are counted', () => {
  const book = newBook();
  book.cards.add('a');
  assert.equal(isWhole(cardTile('a'), book), true);
  state.printView = 'chips';
  assert.equal(isWhole(cardTile('a'), book), false);
  state.printView = 'off';
});
