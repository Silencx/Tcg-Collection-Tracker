// The question before a backup is restored: calm for someone who has nothing yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETCHKSTORE, SETUPSTORE } from '../js/config.js';

const store = new Map();
globalThis.localStorage = new Proxy(
  {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => void store.set(k, String(v)),
    removeItem: k => {
      store.delete(k);
    },
  },
  { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
);

let reloads = 0;
globalThis.location = {
  hash: '',
  reload: () => {
    reloads++;
  },
};
globalThis.CustomEvent = class {
  constructor(type) {
    this.type = type;
  }
};
const el = () => ({ click() {}, remove() {}, style: {}, append() {}, appendChild() {} });
globalThis.document = {
  createElement: el,
  getElementById: () => null,
  body: { appendChild() {}, className: '' },
  dispatchEvent() {},
  addEventListener() {},
};
const { state } = await import('../js/state.js');
const { importData } = await import('../js/ui/io.js');
const { ask } = await import('../js/ui/ask.js');

let asked = null,
  answer = false;
ask.confirm = async question => {
  asked = question;
  return answer;
};
ask.tell = async () => {};
const file = JSON.stringify({ tool: 'pokemon-master-set-tool', keys: { [SETCHKSTORE]: '["EN_sv05-001"]' } });
const pick = () => importData({ files: [new Blob([file])], value: 'x' });

test('with lists of your own it warns that they are replaced', async () => {
  state.ssChecked.add('EN_sv05-002');
  await pick();
  assert.equal(asked.act, 'Replace');
  assert.equal(asked.danger, true);
  assert.equal(store.has(SETUPSTORE), false, 'cancelled: nothing is written');
  state.ssChecked.clear();
});

test('someone new is asked calmly, and the first setup does not come back', async () => {
  answer = true;
  await pick();
  assert.equal(asked.act, 'Restore');
  assert.ok(!asked.danger);
  assert.equal(store.get(SETCHKSTORE), '["EN_sv05-001"]');
  assert.equal(store.get(SETUPSTORE), 'done');
  assert.equal(reloads, 1);
});
