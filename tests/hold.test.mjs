// Holding a card on a touch screen opens it, and so does a right click: ui/hold.js.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const saved = new Map();
globalThis.localStorage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k) };
const doc = {},
  onPage = [];
const node = () => ({
  children: [],
  setAttribute() {},
  addEventListener(type, fn) {
    this[type] = fn;
  },
  append(...more) {
    this.children.push(...more);
  },
  remove() {
    onPage.splice(onPage.indexOf(this), 1);
  },
});
globalThis.document = {
  addEventListener: (type, fn) => (doc[type] = fn),
  removeEventListener: type => delete doc[type],
  createElement: node,
  querySelector: () => null,
  body: { append: n => onPage.push(n) },
};
let touchScreen = false;
globalThis.window = { matchMedia: () => ({ matches: touchScreen }) };
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
const { onHold, openWord, showTip } = await import('../js/ui/hold.js');

function setup() {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  const on = {},
    opened = [],
    tile = {};
  onHold({ addEventListener: (type, fn) => (on[type] = fn) }, () => tile, t => opened.push(t)); // prettier-ignore
  const down = (more = {}) =>
    on.pointerdown({ pointerType: 'touch', isPrimary: true, clientX: 50, clientY: 50, target: { closest: () => null }, ...more });
  /** @returns {boolean} whether the browser's own menu stays away */
  const menu = e => {
    let refused = false;
    on.contextmenu({ preventDefault: () => (refused = true), ...e });
    return refused;
  };
  return { on, opened, tile, down, menu };
}

test('a finger that stays opens the card, and its lifting ticks nothing', () => {
  const { opened, tile, down } = setup();
  down();
  mock.timers.tick(449);
  assert.equal(opened.length, 0);
  mock.timers.tick(1);
  assert.deepEqual(opened, [tile]);
  let stopped = 0;
  doc.click({ preventDefault: () => stopped++, stopPropagation: () => stopped++ });
  assert.equal(stopped, 2);
  doc.contextmenu({ preventDefault: () => stopped++, stopPropagation: () => stopped++ });
  assert.equal(stopped, 4, 'nor does the phone offer to save the large picture');
  doc.pointerup();
  mock.timers.tick(400);
  assert.equal(doc.click, undefined, 'the next tap counts again');
  assert.equal(doc.contextmenu, undefined);
});

test('a tap, a scroll, a mouse that stays, a second finger and a button on the tile do not', () => {
  const { on, opened, down } = setup();
  down();
  on.pointerup();
  down();
  on.pointermove({ clientX: 50, clientY: 70 });
  down();
  on.pointercancel();
  down({ pointerType: 'mouse', button: 0 });
  down({ isPrimary: false });
  down({ target: { closest: () => ({}) } });
  mock.timers.tick(1000);
  assert.equal(opened.length, 0);
});

test('a finger that trembles still holds, and the menu of the phone neither shows nor opens it again', () => {
  const { on, opened, down, menu } = setup();
  down();
  on.pointermove({ clientX: 54, clientY: 53 });
  mock.timers.tick(450);
  assert.equal(opened.length, 1);
  assert.ok(menu({ pointerType: 'touch', button: 0 }));
  assert.ok(menu({ button: 0 }), 'also in a browser that does not say it was a finger');
  assert.equal(opened.length, 1);
  doc.pointerup();
});

test('on a phone whose own menu comes first, that opens the card, and only once', () => {
  const { opened, down, menu } = setup();
  down();
  assert.ok(menu({ pointerType: 'touch', button: 0 }));
  mock.timers.tick(1000);
  assert.equal(opened.length, 1);
  doc.pointerup();
});

test('a right click opens the card once, and with Shift it is the browser’s', () => {
  const { opened, down, menu } = setup();
  down({ pointerType: 'mouse', button: 2 });
  assert.ok(menu({ pointerType: 'mouse', button: 2 }));
  mock.timers.tick(1000);
  assert.equal(opened.length, 1);
  assert.ok(!menu({ pointerType: 'mouse', button: 2, shiftKey: true }));
  assert.equal(opened.length, 1);
});

test('the menu key, and Shift + F10, open the card', () => {
  const { opened, menu } = setup();
  assert.ok(menu({ pointerType: '', button: 0 }));
  assert.ok(menu({ pointerType: '', button: 0, shiftKey: true }));
  assert.equal(opened.length, 2);
});

test('the tip is about the mouse or about the finger, and each goes for good on its own', () => {
  saved.clear();
  onPage.length = 0;
  saved.set('tcgHoldTip_v1', '1'); // dismissed the one there was
  assert.equal(openWord(), 'Right-click');
  showTip();
  showTip();
  assert.equal(onPage.length, 1, 'someone on a computer gets the new one, once');
  onPage[0].children[0].click();
  assert.equal(onPage.length, 0);
  showTip();
  assert.equal(onPage.length, 0);
  touchScreen = true;
  assert.equal(openWord(), 'Hold');
  showTip();
  assert.equal(onPage.length, 0, 'on a phone it was read');
  touchScreen = false;
});
