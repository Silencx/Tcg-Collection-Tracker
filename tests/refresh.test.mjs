// "Check for new cards" with TCGdex down, or half down: the list that is there stays.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { newerList, sameCards } from '../js/api/refresh-model.js';

const json = body => ({ ok: true, status: 200, json: async () => body });
const down = () => {
  throw new TypeError('fetch failed');
};
let tcgdex = down;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (!u.startsWith('file:')) return tcgdex(u, init);
  const file = Object.keys(files).find(k => u.endsWith(`/data/${k}`));
  return file ? json(structuredClone(files[file])) : { ok: false, status: 404 };
};
const files = {
  'sets.json': { builtAt: 'x', names: { en: { sv05: 'S' } }, dates: { sv05: '2024-03-22' }, setSeries: { sv05: 'sv' }, series: {} },
};
const { router, resetHealth } = await import('../js/api/router.js');
beforeEach(resetHealth);

const card = (id, species, variants) => ({ id, name: species, species, ...(variants && { variants }) });
const OLD = {
  cards: [card('sv05-1', 'Eevee', { normal: true }), card('sv05-2', 'Mew', { holo: true })],
  noVersions: [],
  setNamesAll: { en: { sv05: 'S' }, de: { sv05: 'DE S' } },
  setMeta: { dates: { sv05: '2024' }, symbols: {} },
};
const got = over => ({ ...structuredClone(OLD), missing: [], ...over });

test('a refresh that fails keeps the old list, and one after it can still work', async () => {
  const set = { pokes: ['Eevee', 'Mew'], parts: [] };
  tcgdex = down;
  const failed = await router.getMasterCards(set, { forceRefresh: true }).catch(() => null);
  assert.equal(failed, null);
  assert.equal(newerList(failed, OLD), OLD);
  tcgdex = async (u, init) => {
    if (u.endsWith('/graphql')) return json({ data: { cards: [] } });
    if (init?.method || !u.includes('/en/cards?')) return { ok: false, status: 404 };
    return json(['Eevee', 'Mew'].filter(n => u.endsWith(`name=${n}`)).flatMap(n => [1, 2, 3].map(i => ({ id: `sv05-${n}${i}`, name: n }))));
  };
  const res = await router.getMasterCards(set, { forceRefresh: true });
  const list = newerList(got({ cards: res.cards, noVersions: [] }), OLD);
  assert.equal(list.cards.length, 6);
});

test('a list without one of the Pokémon does not take the place of a whole one', () => {
  assert.equal(newerList(got({ cards: OLD.cards.slice(0, 1), missing: ['Mew'] }), OLD), OLD);
  const short = { ...OLD, missing: ['Mew', 'Abra'] };
  assert.notEqual(newerList(got({ missing: ['Abra'] }), short), short, 'one that is less short does');
  assert.equal(newerList(null, null), null);
  const first = got({ missing: ['Mew'] });
  assert.equal(newerList(first, null), first, 'without an old list it is shown');
});

test('one of the two searches for a Pokémon fails: it is named, not left out in silence', async () => {
  tcgdex = async u => {
    if (u.endsWith('/graphql')) return json({ data: { cards: [] } });
    if (u.includes('dexId=')) return down();
    return u.includes('/en/cards?') ? json([{ id: 'sv05-1', name: 'Eevee' }]) : { ok: false, status: 404 };
  };
  assert.deepEqual((await router.getMasterCards({ pokes: ['Eevee'], parts: [] }, { forceRefresh: true })).missing, ['Eevee']);
});

test('a language whose sets did not come keeps them; with no names at all TCGdex was down', () => {
  const list = newerList(
    got({ cards: [...OLD.cards, card('new-1', 'Mew')], setNamesAll: { en: { sv05: 'New' }, de: {} }, setMeta: { dates: {} } }),
    OLD,
  );
  assert.deepEqual(list.setNamesAll, { en: { sv05: 'New' }, de: { sv05: 'DE S' } });
  assert.deepEqual(list.setMeta.dates, { sv05: '2024' });
  assert.equal(list.cards.length, 3);
  assert.equal(newerList(got({ setNamesAll: { en: {}, de: {} } }), OLD), OLD);
});

test('a binder keeps the Japanese cards it had when their file does not load', async () => {
  const store = new Map();
  globalThis.localStorage = new Proxy(
    { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
  );
  globalThis.window = { addEventListener() {} };
  globalThis.CustomEvent = class {};
  globalThis.document = { dispatchEvent() {}, addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] };
  Object.assign(files, {
    'cat/index.json': { builtAt: 'x', langs: { en: { cards: 1, sets: 1, shards: ['e'] } } },
    'cat/en/cards-e.json': { builtAt: 'x', rows: [['sv05', '1', 'Eevee', 'P']] },
    'jp-cat/sets.json': { sets: [{ key: 'S', name: 'S', date: '2024-01-01' }] },
  });
  tcgdex = down;
  const { state } = await import('../js/state.js');
  const { fetchTmsCardsForPoke } = await import('../js/ui/tms.js');
  state.tmsPokeCache.set('Eevee', [{ id: 'JP_S_1', lang: 'JP', imgKey: 'x', rules: 2 }]);
  const ids = (await fetchTmsCardsForPoke('Eevee')).map(c => c.id);
  assert.ok(ids.includes('JP_S_1') && ids.includes('EN_sv05-1'), ids.join());
  assert.equal(state.tmsCacheTimes.get('Eevee'), 0, 'asked again next time');
});

test('versions that did not come are kept, and the same cards are not drawn again', () => {
  const bare = got({ cards: OLD.cards.map(({ variants: _, ...c }) => c), noVersions: ['Eevee', 'Mew'] });
  const list = newerList(bare, OLD);
  assert.deepEqual(list.noVersions, []);
  assert.equal(sameCards(list, OLD), true);
  assert.equal(sameCards(got({ cards: [...OLD.cards, card('a-1', 'Mew')] }), OLD), false);
  assert.equal(sameCards(got({ cards: [OLD.cards[0], card('a-1', 'Mew', {})] }), OLD), false);
});
