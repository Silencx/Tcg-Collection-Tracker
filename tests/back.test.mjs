import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkBack } from '../js/ui/back.js';

/** A browser's history that answers go() later, as a real one does, and a pile of dialogs. */
function setup(state = null) {
  const queue = [],
    entries = [state];
  let at = 0,
    back = null;
  const open = [];
  const history = {
    scrollRestoration: 'auto',
    get state() {
      return entries[at];
    },
    pushState(s) {
      entries.splice(++at, Infinity, s);
    },
    replaceState(s) {
      entries[at] = s;
    },
    go(n) {
      queue.push(() => {
        at += n;
        back.onPop({ state: entries[at] ?? null });
      });
    },
  };
  back = mkBack({ history, count: () => open.length, closeTop: () => close(), later: fn => queue.push(fn) });
  const show = name => (open.push(name), back.opened());
  const close = () => (open.pop(), back.closed());
  const run = () => {
    for (let n = 0; queue.length; n++) {
      assert.ok(n < 50, 'it goes on for ever');
      queue.shift()();
    }
  };
  const press = n => (history.go(n), run());
  return { history, open, show, close, run, press, at: () => at };
}

test('back closes the top dialog, then the one under it, and only then leaves', () => {
  const t = setup();
  t.show('search');
  t.show('card');
  t.press(-1);
  assert.deepEqual(t.open, ['search']);
  t.press(-1);
  assert.deepEqual(t.open, []);
  assert.equal(t.at(), 0);
});

test('a dialog closed with its own button leaves no step behind', () => {
  const t = setup();
  t.show('search');
  t.show('card');
  t.close();
  t.run();
  assert.equal(t.at(), 1);
  t.close();
  t.run();
  assert.equal(t.at(), 0);
  assert.equal(t.history.scrollRestoration, 'auto');
});

test('one that closes for another passes its step on', () => {
  const t = setup();
  t.show('new set');
  t.close();
  t.show('card');
  t.run();
  assert.equal(t.at(), 1);
  t.press(-1);
  assert.deepEqual([t.open, t.at()], [[], 0]);
});

test('one opened while the browser is still going back gets its own step', () => {
  const t = setup();
  t.show('search');
  t.close();
  t.history.go = (go => n => (go(n), t.show('card')))(t.history.go);
  t.run();
  assert.deepEqual([t.open, t.at()], [['card'], 1]);
});

test('forward does not bring a closed dialog back, nor a step without one', () => {
  const t = setup();
  t.show('card');
  t.press(-1);
  t.press(1);
  assert.deepEqual([t.open, t.at()], [[], 0]);
});

test('a page reloaded with a dialog open starts clean', () => {
  const t = setup({ dialogs: 1 });
  assert.equal(t.history.state, null);
  t.show('card');
  t.press(-1);
  assert.deepEqual([t.open, t.at()], [[], 0]);
});
