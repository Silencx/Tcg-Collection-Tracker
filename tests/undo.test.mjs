// Taking a bulk tick back (js/ticks-model.js, js/ui/undo.js): exactly what was there before,
// cards and prints, and nothing that was ticked elsewhere in the meantime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeLabel, copyTicks, mergeTicks, revertTicks, ticksChanged } from '../js/ticks-model.js';

const book = (cards, prints = []) => ({ cards: new Set(cards), prints: new Set(prints) });
const shown = b => [[...b.cards].sort(), [...b.prints].sort()];

/** Run `mutate` on the book and return what it changed. */
function change(b, mutate) {
  const before = copyTicks(b);
  mutate(b);
  return ticksChanged(before, b);
}
const all = Array.from({ length: 207 }, (_, i) => `EN_x-${i + 1}`);
const selectAll = b => all.forEach(id => b.cards.add(id));
const clear = b => {
  b.cards.clear();
  b.prints.clear();
};

test('Select all over two ticks, then undo: the two ticks, not none', () => {
  const b = book(['EN_x-4', 'EN_x-9'], ['EN_x-4#reverse']);
  const c = change(b, selectAll);
  assert.equal(changeLabel(c), 'Ticked 205 cards');
  revertTicks(b, c);
  assert.deepEqual(shown(b), [['EN_x-4', 'EN_x-9'], ['EN_x-4#reverse']]);
});

test('Select all, Deselect all, and undo twice', () => {
  const b = book(['EN_x-4', 'EN_x-9'], ['EN_x-4#reverse', 'EN_x-4#normal']);
  const before = shown(b);
  const one = change(b, selectAll),
    full = shown(b);
  const two = change(b, clear);
  assert.equal(changeLabel(two), 'Unticked 207 cards');
  revertTicks(b, two);
  assert.deepEqual(shown(b), full);
  revertTicks(b, one);
  assert.deepEqual(shown(b), before);
});

test('prints ticked on a card that was owned without one go back to none named', () => {
  const b = book(['a']);
  const c = change(b, x => ['a#normal', 'a#reverse'].forEach(p => x.prints.add(p)));
  assert.equal(changeLabel(c), 'Ticked 2 versions');
  revertTicks(b, c);
  assert.deepEqual(shown(b), [['a'], []]);
});

test('ticks made since on other cards stay, and no print is left without its card', () => {
  const b = book(['a', 'b'], ['a#normal', 'b#normal']);
  const cleared = change(b, clear);
  b.cards.add('later').add('c');
  revertTicks(b, cleared);
  assert.deepEqual(shown(b), [
    ['a', 'b', 'c', 'later'],
    ['a#normal', 'b#normal'],
  ]);

  const ticked = change(b, x => x.cards.add('n'));
  b.prints.add('n#holo'); // named after the bulk tick
  revertTicks(b, ticked);
  assert.ok(!b.cards.has('n') && !b.prints.has('n#holo'));
});

test('a change of nothing is no change', () => {
  assert.equal(
    change(book(['a']), x => x.cards.add('a')),
    null,
  );
});

test("an undo written over another tab's ticks keeps them", () => {
  const b = book(['a']);
  const c = change(b, selectAll);
  const saved = new Set(b.cards); // what this tab wrote
  const stored = [...saved, 'other-tab']; // and the other one after it
  revertTicks(b, c);
  assert.deepEqual([...mergeTicks(stored, saved, b.cards)].sort(), ['a', 'other-tab']);
});

test('the bar goes when another page opens, and its old button then does nothing', async () => {
  const el = () => ({
    hidden: true,
    textContent: '',
    on: null,
    addEventListener(_, run) {
      this.on = run;
    },
  });
  const parts = { '#undo-text': el(), '#undo-btn': el(), '#undo-close': el() };
  const bar = { hidden: true, querySelector: s => parts[s] };
  globalThis.document = { getElementById: () => bar, dispatchEvent() {} };
  const { forgetUndo, initUndo, offerUndo } = await import('../js/ui/undo.js');
  initUndo();
  let back = 0;
  offerUndo('Removed Pikachu', () => back++);
  assert.deepEqual([bar.hidden, parts['#undo-text'].textContent], [false, 'Removed Pikachu']);
  forgetUndo();
  assert.equal(bar.hidden, true);
  parts['#undo-btn'].on();
  assert.equal(back, 0);
  delete globalThis.document;
});
