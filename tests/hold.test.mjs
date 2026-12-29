// Holding a card on a touch screen opens it: ui/hold.js.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => '1', setItem() {}, removeItem() {} };
const doc = {};
globalThis.document = { addEventListener: (type, fn) => (doc[type] = fn), removeEventListener: type => delete doc[type] };
const { onHold } = await import('../js/ui/hold.js');

function setup() {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  const on = {},
    opened = [],
    tile = {};
  onHold({ addEventListener: (type, fn) => (on[type] = fn) }, () => tile, t => opened.push(t)); // prettier-ignore
  const down = (more = {}) =>
    on.pointerdown({ pointerType: 'touch', isPrimary: true, clientX: 50, clientY: 50, target: { closest: () => null }, ...more });
  return { on, opened, tile, down };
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

test('a tap, a scroll, the right mouse button, a second finger and a button on the tile do not', () => {
  const { on, opened, down } = setup();
  down();
  on.pointerup();
  down();
  on.pointermove({ clientX: 50, clientY: 70 });
  down();
  on.pointercancel();
  down({ pointerType: 'mouse', button: 2 });
  down({ isPrimary: false });
  down({ target: { closest: () => ({}) } });
  mock.timers.tick(1000);
  assert.equal(opened.length, 0);
});

test('a mouse that stays opens the card too', () => {
  const { opened, down } = setup();
  down({ pointerType: 'mouse', button: 0 });
  mock.timers.tick(450);
  assert.equal(opened.length, 1);
  doc.pointerup();
});

test('a finger that trembles still holds, and the menu of the phone stays away', () => {
  const { on, opened, down } = setup();
  down();
  on.pointermove({ clientX: 54, clientY: 53 });
  mock.timers.tick(450);
  assert.equal(opened.length, 1);
  let refused = 0;
  on.contextmenu({ preventDefault: () => refused++ });
  down({ pointerType: 'mouse' });
  on.contextmenu({ preventDefault: () => refused++ });
  assert.equal(refused, 1, 'a right click with a mouse keeps its menu');
});
