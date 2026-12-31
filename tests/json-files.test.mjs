import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsonFiles } from '../js/api/json-files.js';

const load = jsonFiles('http://x/data/');
let calls = 0;
const answer = fn => {
  calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return fn();
  };
};

test('concurrent and later reads share one request', async () => {
  answer(() => ({ ok: true, json: async () => ({ a: 1 }) }));
  assert.deepEqual(await Promise.all([load('a.json'), load('a.json')]), [{ a: 1 }, { a: 1 }]);
  await load('a.json');
  assert.equal(calls, 1);
});

test('a missing file is null and asked for once', async () => {
  answer(() => ({ ok: false }));
  assert.equal(await load('b.json'), null);
  assert.equal(await load('b.json'), null);
  assert.equal(calls, 1);
});

test('a server that is down for a moment is asked again', async () => {
  answer(() => ({ ok: false, status: 503 }));
  assert.equal(await load('d.json'), null);
  answer(() => ({ ok: true, json: async () => 6 }));
  assert.equal(await load('d.json'), 6);
});

test('no connection is null for now, and asked again', async () => {
  answer(() => {
    throw new Error('offline');
  });
  assert.equal(await load('c.json'), null);
  answer(() => ({ ok: true, json: async () => 5 }));
  assert.equal(await load('c.json'), 5);
});
