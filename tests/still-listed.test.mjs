// Search files are rebuilt weekly, so search can find a card its page no longer shows. A new
// tick asks still-listed.js first. fetch is stubbed as in router-overrides.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const files = {
  'cat/index.json': { builtAt: 'x', langs: { en: { cards: 1, sets: 1, shards: ['p'] }, de: { cards: 1, sets: 1, shards: ['p'] } } },
  'cat/en/cards-p.json': { builtAt: 'x', rows: [['svp', '001', 'Pikachu', 'P', [25]]] },
  'cat/de/cards-p.json': { builtAt: 'x', rows: [['svp', '001', 'Pikachu', 'P']] },
  'sets.json': {
    builtAt: 'x',
    names: { en: { svp: 'Promos' } },
    dates: {},
    symbols: {},
    logos: {},
    counts: {},
    setSeries: {},
    series: {},
    lang: {},
  },
  'jp-cat/sets.json': { builtAt: 'x', sets: [{ key: 'vstar-universe', name: 'VSTAR Universe', code: 'S12a', date: '2022-12-02' }] },
  'jp-cat/cards-p.json': { builtAt: 'x', rows: [['vstar-universe', '001/172', 'Pikachu', null, '1']] },
  'overrides.json': {
    schemaVersion: 1,
    overrides: [
      { lang: 'en', set: 'svp', number: '013', name: 'Pikachu', dexId: [25], source: 'https://x', issue: 1 },
      { lang: 'ja', set: 'vstar-universe', number: '263/172', name: 'Pikachu VMAX', source: 'https://x', issue: 5 },
    ],
  },
};
let live = null; // TCGdex's answer for a set, or null when it is down

globalThis.fetch = async url => {
  const u = String(url);
  if (!u.startsWith('file:')) {
    if (live && u.includes('/sets/')) return { ok: true, status: 200, json: async () => structuredClone(live) };
    throw new TypeError('fetch failed');
  }
  const key = Object.keys(files).find(k => u.endsWith(`/data/${k}`));
  if (!key) return { ok: false, status: 404, json: async () => null };
  return { ok: true, status: 200, json: async () => structuredClone(files[key]) };
};

const { inPokemonList, inSetList } = await import('../js/api/still-listed.js');

test('Master sets and My binder: a listed card, and one added by hand, may be ticked', async () => {
  assert.equal(await inPokemonList('svp-001', 'DE', ['Pikachu']), true);
  assert.equal(await inPokemonList('svp-013', 'EN', ['Pikachu']), true);
  assert.equal(await inPokemonList('vstar-universe_1', 'JP', ['Pikachu']), true);
  assert.equal(await inPokemonList('vstar-universe_263', 'JP', ['Pikachu']), true);
});

test('a card removed or renumbered since the search files were built is refused', async () => {
  assert.equal(await inPokemonList('svp-002', 'EN', ['Pikachu']), false);
  assert.equal(await inPokemonList('vstar-universe_2', 'JP', ['Pikachu']), false);
});

test('a list that cannot be loaded is not "no longer listed"', async () => {
  assert.equal(await inPokemonList('vstar-universe_9', 'JP', ['Mew']), null); // no such shard
  assert.equal(await inSetList('nowhere-1', 'nowhere', 'en'), null);
});

test('Sets: the live list decides, and the catalogue when TCGdex is down', async () => {
  assert.equal(await inSetList('svp-001', 'svp', 'de'), true);
  live = { id: 'svp', name: 'Promos', cards: [{ id: 'svp-001a', localId: '001a', name: 'Pikachu' }] };
  assert.equal(await inSetList('svp-001', 'svp', 'en'), false);
  assert.equal(await inSetList('svp-001a', 'svp', 'en'), true);
});
