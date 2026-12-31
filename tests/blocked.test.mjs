// A browser that blocks cookies and site data: every use of localStorage throws, already on
// reading. The app has to start, keep things in memory, and know that nothing is saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETCHKSTORE } from '../js/config.js';

let working = null;
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() {
    if (working) return working;
    throw new DOMException('The operation is insecure.', 'SecurityError');
  },
});
globalThis.window = { addEventListener() {} };
globalThis.CustomEvent = class {};
globalThis.document = { dispatchEvent() {}, addEventListener() {}, getElementById: () => null };

const storage = await import('../js/storage.js');
const { state, addMset, flushAll, msetTicks, saveSetChk, unsavedTicks } = await import('../js/state.js');

test('the app starts, and knows', () => {
  assert.equal(storage.isBlocked(), true);
  assert.equal(storage.get('tcgX'), null);
  assert.equal(storage.has('tcgX'), false);
  assert.deepEqual(storage.keys('tcg'), []);
  storage.remove('tcgX');
  assert.equal(storage.getJSON('tcgX', 7), 7);
});

test('it works until the page closes, without a warning about a full storage', () => {
  let warned = 0;
  storage.setQuotaErrorHandler(
    () => warned++,
    () => {},
  );
  state.ssChecked.add('EN_sv05-001');
  saveSetChk();
  const id = addMset({ name: 'Mine', pokes: ['Mew'], parts: [], langs: ['EN'] });
  msetTicks(id).cards.add('EN_sv05-002');
  msetTicks(id).save();
  flushAll();
  assert.equal(storage.get(SETCHKSTORE), '["EN_sv05-001"]');
  assert.equal(warned, 0);
  assert.equal(unsavedTicks().size, 0);
});

test('storage that works later is not written over: what is in it was never read', () => {
  const written = [];
  working = { getItem: () => '["EN_base1-4"]', setItem: (k, v) => written.push([k, v]), removeItem: k => written.push([k]) };
  state.ssChecked.add('EN_sv05-003');
  saveSetChk();
  flushAll();
  storage.remove(SETCHKSTORE);
  assert.deepEqual(written, []);
});
