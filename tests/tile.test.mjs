// What a click, a double click and a key do to a tile, and bulk ticks: ui/tile.js, which
// all three modes use. The elements are small stand-ins with only what those paths touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { onTiles, tickTiles } = await import('../js/ui/tile.js');
const { state, rememberPlace } = await import('../js/state.js');
const { applyCard, applyPrint, printId, writeTicks } = await import('../js/ui/prints-model.js');

const KEYS = { a: ['normal', 'reverse'], b: [] };
const newBook = () => ({ cards: new Set(), prints: new Set(), keysOf: id => KEYS[id] || [], on: 'done' });
const cardTile = id => ({ dataset: { id } });
const printTile = (card, print) => ({ dataset: { id: printId(card, print), card, print } });

/** A container with one tile, and the events a browser sends for each gesture. */
function setup(tile, saved = () => {}) {
  const book = newBook(),
    handlers = {},
    previews = [];
  onTiles(
    {
      addEventListener: (type, fn) => {
        handlers[type] = fn;
      },
      contains: () => true,
    },
    '.card',
    {
      book,
      toggle(t, id, key) {
        if (key) applyPrint(book.cards, book.prints, id, key, !book.prints.has(printId(id, key)), book.keysOf(id));
        else applyCard(book.cards, book.prints, id, !book.cards.has(id));
        saved();
      },
      restore(t, id, ticks) {
        writeTicks(book.cards, book.prints, id, ticks);
        saved();
      },
      preview: (id, print, ticks) => previews.push(ticks ? [id, print, ticks] : [id, print]),
    },
  );
  // `on`: the part of the tile under the mouse, by its class.
  const target = (on, dataset = {}) => ({
    dataset,
    closest: sel => (sel === '.card' ? tile : on && sel.split(', ').includes(on) ? { dataset } : null),
    matches: sel => sel === '.card' && !on,
  });
  const send = (type, t, more) => handlers[type]({ target: t, preventDefault() {}, ...more });
  return {
    book,
    previews,
    click: (on, dataset) => send('click', target(on, dataset), { detail: 1 }),
    double(on, dataset) {
      const t = target(on, dataset);
      send('click', t, { detail: 1 });
      send('click', t, { detail: 2 });
      send('dblclick', t, { detail: 2 });
    },
    press: (name, on) => send('keydown', target(on, on ? {} : tile.dataset), { ['key']: name }),
  };
}

test('a click ticks the card, a second one unticks it', () => {
  const s = setup(cardTile('b'));
  s.click();
  assert.deepEqual([...s.book.cards], ['b']);
  s.click();
  assert.equal(s.book.cards.size, 0);
  assert.equal(s.previews.length, 0);
});

test('a double click opens the preview and leaves the ticks as they were', () => {
  const s = setup(cardTile('a'));
  s.book.cards.add('a');
  s.book.prints.add(printId('a', 'reverse'));
  s.double();
  assert.deepEqual(s.previews, [['a', undefined]]);
  assert.deepEqual([...s.book.cards], ['a']);
  assert.deepEqual([...s.book.prints], [printId('a', 'reverse')]);
});

test('a print tile ticks its print, and its preview is of that print', () => {
  const s = setup(printTile('a', 'reverse'));
  s.click();
  assert.deepEqual([...s.book.prints], [printId('a', 'reverse')]);
  assert.ok(s.book.cards.has('a'), 'owning a print is owning the card');
  s.double();
  assert.deepEqual(s.previews, [['a', 'reverse']]);
  assert.deepEqual([...s.book.prints], [printId('a', 'reverse')]);
});

test('the magnifier opens the preview and never ticks', () => {
  const s = setup(cardTile('a'));
  s.click('.preview-btn');
  assert.equal(s.previews.length, 1);
  assert.equal(s.book.cards.size, 0);
});

const rowOf = id => ({ dataset: { id, versions: 'rows' }, querySelectorAll: () => [] });

test('a line of the list ticks its own print, and a double tap on it is one tick', () => {
  const s = setup(rowOf('a'));
  s.double('.prow', { ['key']: 'reverse' });
  assert.deepEqual([...s.book.prints], [printId('a', 'reverse')]);
  assert.equal(s.previews.length, 0);
});

test('a stacked card opens large, and its versions are ticked there', () => {
  const icon = { dataset: { ['key']: 'normal' } };
  const s = setup({ dataset: { id: 'a', versions: 'stack' }, isConnected: true, querySelectorAll: () => [icon, icon] });
  s.double();
  assert.equal(s.book.cards.size, 0, 'a click only opens it');
  assert.equal(s.previews.length, 1);
  s.previews[0][2].toggle('reverse');
  assert.deepEqual([...s.book.prints], [printId('a', 'reverse')]);
});

test('the line of a card with one version ticks the card, and the rest of the row opens it', () => {
  const s = setup(rowOf('b'));
  s.click('.prow');
  assert.deepEqual([...s.book.cards], ['b']);
  s.click();
  assert.deepEqual([...s.book.cards], ['b']);
  assert.deepEqual(s.previews, [['b', undefined]]);
});

test('Space and Enter tick the tile, but not from a button on it', () => {
  const s = setup(cardTile('b'));
  s.press(' ');
  assert.ok(s.book.cards.has('b'));
  s.press('Enter');
  assert.ok(!s.book.cards.has('b'));
  s.press(' ', '.preview-btn');
  s.press('Tab');
  assert.equal(s.book.cards.size, 0);
});

test('bulk ticks: cards, prints, and unticked cards lose their prints', () => {
  const book = newBook();
  tickTiles([printTile('a', 'normal'), printTile('a', 'reverse'), cardTile('b')], true, book);
  assert.deepEqual([...book.cards].sort(), ['a', 'b']);
  assert.equal(book.prints.size, 2);
  tickTiles([cardTile('a')], false, book);
  assert.deepEqual([...book.cards], ['b']);
  assert.equal(book.prints.size, 0);
});

test('a double click looks at a card, so Home still continues where a card was ticked before', () => {
  rememberPlace({ mode: 'master' });
  const t = cardTile('a');
  const { double, book } = setup(t, () => rememberPlace({ mode: 'tms' }));
  double();
  assert.equal(book.cards.size, 0);
  assert.deepEqual(state.lastPlaces, [{ mode: 'master' }]);
});
