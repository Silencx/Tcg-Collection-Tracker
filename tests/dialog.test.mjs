// The keyboard in a dialog (ui/dialog.js), with stand-ins for the page and its buttons.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let onKey;
globalThis.document = {
  activeElement: null,
  addEventListener: (type, fn) => {
    onKey = fn;
  },
};
const { enterDialog, leaveDialog } = await import('../js/ui/dialog.js');

const button = name => ({
  name,
  offsetParent: {},
  isConnected: true,
  focus() {
    document.activeElement = this;
  },
});
const dialog = (...names) => {
  const list = names.map(button);
  return { list, querySelectorAll: () => list };
};
const focused = () => document.activeElement?.name;
function press(name, shiftKey = false) {
  const e = {
    ['key']: name,
    shiftKey,
    stopped: false,
    prevented: false,
    stopPropagation() {
      this.stopped = true;
    },
    preventDefault() {
      this.prevented = true;
    },
  };
  onKey(e);
  return e;
}

test('focus goes in, wraps at both ends, and comes back', () => {
  button('opener').focus();
  const box = dialog('close', 'middle', 'last');
  enterDialog(box, () => {});
  assert.equal(focused(), 'close');
  press('Tab', true);
  assert.equal(focused(), 'last');
  press('Tab');
  assert.equal(focused(), 'close');
  assert.equal(press('Tab').prevented, false, 'the browser moves it in between');
  button('outside').focus();
  press('Tab');
  assert.equal(focused(), 'close');
  leaveDialog(box);
  assert.equal(focused(), 'opener');
});

test('Escape closes the dialog on top, one at a time', () => {
  button('opener').focus();
  const closed = [],
    under = dialog('u'),
    over = dialog('o');
  enterDialog(under, () => {
    closed.push('under');
    leaveDialog(under);
  });
  enterDialog(over, () => {
    closed.push('over');
    leaveDialog(over);
  });
  assert.ok(press('Escape').stopped);
  assert.deepEqual(closed, ['over']);
  assert.equal(focused(), 'u');
  press('Escape');
  assert.deepEqual(closed, ['over', 'under']);
  assert.equal(focused(), 'opener');
  assert.equal(press('Escape').stopped, false, 'without a dialog the page gets the key');
});

test('showing an open dialog again keeps the way back', () => {
  button('opener').focus();
  const box = dialog('close');
  enterDialog(box, () => {});
  enterDialog(box, () => {});
  leaveDialog(box);
  assert.equal(focused(), 'opener');
});
