// A card list whose versions TCGdex did not answer for says so (`noVersions`), and one whose
// cards simply have none does not. fetch is stubbed: data/ files come from a table, TCGdex
// does what `tcgdex` says.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CACHESTORE, TMSCACHESTORE } from '../js/config.js';
import { countVersions, gapsOf, keepVersions, looksUnread } from '../js/api/versions-model.js';

const FLAGS = { normal: true, reverse: true, holo: false, firstEdition: false, wPromo: false };
const FULL = Array.from({ length: 40 }, (_, i) => ['sv05', String(i + 1), 'Eevee', 'P']);
const files = {
  'cat/index.json': { builtAt: 'x', langs: { en: { cards: 43, sets: 1, shards: ['e', 'm'] } } },
  'cat/en/cards-e.json': { builtAt: 'x', rows: FULL },
  'cat/en/cards-m.json': {
    builtAt: 'x',
    rows: [
      ['sv05', '51', 'Mew', 'P'],
      ['sv05', '52', 'Mew ex', 'P'],
    ],
  },
  'sets.json': { builtAt: 'x', names: { en: { sv05: 'S' } }, dates: { sv05: '2024-03-22' }, setSeries: { sv05: 'sv' }, series: {} },
};

const json = body => ({ ok: true, status: 200, json: async () => body });
const refuse = status => ({ ok: false, status, json: async () => null });
const full = id => ({ id, set: { id: 'sv05' }, variants: FLAGS });
const EEVEES = FULL.map(r => `sv05-${r[1]}`);
const idsFor = f => (f.name === 'Eevee' ? EEVEES : f.name === 'Mew' ? ['sv05-51', 'sv05-52'] : f.id ? EEVEES : []);
const answers = f => json({ data: { cards: idsFor(f).map(full) } });

let tcgdex = {}; // gql(filter), rest(id), set()
let live = 0;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith('file:')) {
    const at = Object.keys(files).find(k => u.endsWith(`/data/${k}`));
    return at ? json(structuredClone(files[at])) : refuse(404);
  }
  live++;
  if (u.endsWith('/graphql')) return tcgdex.gql(JSON.parse(init.body).variables.f, init.signal);
  if (u.includes('/sets/')) return tcgdex.set();
  return tcgdex.rest(u.split('/').pop());
};
const dead = async () => {
  throw new TypeError('fetch failed');
};
const DOWN = { gql: dead, rest: dead, set: dead };
const UP = { gql: answers, rest: async id => json(full(id)), set: dead };

const store = new Map();
globalThis.localStorage = new Proxy(
  { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
);
globalThis.window = { addEventListener() {} };
globalThis.document = { dispatchEvent() {}, addEventListener() {}, getElementById: () => null };

const { getCards, getMasterCards, getSetCards, resetHealth } = await import('../js/api/router.js');
beforeEach(() => {
  resetHealth();
  live = 0;
  tcgdex = UP;
});

test('TCGdex fails: every card is there, and the Pokémon are named', async () => {
  tcgdex = DOWN;
  const res = await getMasterCards({ pokes: ['Eevee', 'Mew'], parts: [] });
  assert.equal(res.cards.length, 42);
  assert.equal(res.missing, undefined);
  assert.deepEqual(res.noVersions, ['Eevee', 'Mew']);
});

test('TCGdex works again: the next visit gets them, with no forced refresh', async () => {
  tcgdex = DOWN;
  assert.ok((await getCards(['Eevee'])).noVersions);
  tcgdex = UP;
  const res = await getCards(['Eevee']);
  assert.equal(res.noVersions, undefined);
  assert.equal(countVersions(res.cards), 40);
});

test('TCGdex does not answer in time: the cards come without versions, and it is said', async () => {
  const hang = (_, signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
  const { getVariants } = await import('../js/api/providers/tcgdex.js');
  tcgdex = { ...DOWN, gql: hang };
  const cards = EEVEES.map(id => ({ id, name: 'Eevee' })),
    unread = new Set();
  // The caller's own time limit, as the router's: no need to sit out the real one.
  const limit = new AbortController();
  setTimeout(() => limit.abort(), 20);
  await getVariants(cards, ['Eevee'], { signal: limit.signal, unread });
  assert.equal(countVersions(cards), 0);
  assert.equal(unread.size, 40);
});

test('only one Pokémon fails: only that one is named', async () => {
  tcgdex = { ...DOWN, gql: async f => (f.name === 'Mew' ? answers(f) : refuse(503)) };
  const res = await getCards(['Eevee', 'Mew']);
  assert.deepEqual(res.noVersions, ['Eevee']);
  assert.equal(countVersions(res.cards), 2);
});

test('errors beside the data: the cards that did come are kept, the others are named', async () => {
  tcgdex = { ...DOWN, gql: async f => json({ errors: [{ message: 'x' }], data: { cards: [null, ...idsFor(f).slice(0, 5).map(full)] } }) };
  const res = await getCards(['Eevee']);
  assert.equal(countVersions(res.cards), 5);
  assert.deepEqual(res.noVersions, ['Eevee']);
});

test('a card TCGdex has no versions for, or does not know, is no failure', async () => {
  const none = id => ({ id, set: { id: 'sv05' }, variants: null });
  tcgdex = { ...UP, gql: async () => json({ data: { cards: [none('sv05-51')] } }), rest: async () => refuse(404) };
  const res = await getCards(['Mew']);
  assert.equal(countVersions(res.cards), 0);
  assert.equal(res.noVersions, undefined);
  // Nor is one it always fails on, while the rest of the answer is whole.
  tcgdex = { ...tcgdex, rest: async () => refuse(500) };
  assert.equal((await getCards(['Mew'])).noVersions, undefined);
});

test('who only counts asks for no versions, and hears of none', async () => {
  tcgdex = DOWN;
  const res = await getMasterCards({ pokes: ['Eevee'], parts: [] }, { variants: false });
  assert.equal(live, 0);
  assert.equal(res.noVersions, undefined);
});

test('a set: only the versions fail, or all of TCGdex, or it has no such list', async () => {
  const set = async () => json({ id: 'sv05', name: 'S', cards: EEVEES.map(id => ({ id, localId: id.slice(5), name: 'Eevee' })) });
  tcgdex = { ...DOWN, set };
  let res = await getSetCards('sv05');
  assert.equal(res.source, 'tcgdex');
  assert.deepEqual(res.noVersions, ['Eevee']);
  tcgdex = DOWN;
  res = await getSetCards('sv05');
  assert.equal(res.source, 'catalogue');
  assert.ok(res.noVersions.length);
  tcgdex = { ...DOWN, set: async () => refuse(404) };
  assert.equal((await getSetCards('sv05')).noVersions, undefined);
  tcgdex = { ...UP, set };
  assert.equal((await getSetCards('sv05')).noVersions, undefined);
});

// ── THE SAVED LISTS ───────────────────────────────────────────────────────────

const card = (id, species, variants) => ({ id, species, name: species, ...(variants && { variants }) });

test('a list with gaps keeps the versions the older one had', () => {
  const old = { noVersions: [], cards: [card('a-1', 'Eevee', FLAGS), card('a-2', 'Eevee')] };
  const same = keepVersions({ noVersions: ['Eevee'], cards: [card('a-1', 'Eevee'), card('a-2', 'Eevee')] }, old);
  assert.deepEqual(same.cards[0].variants, FLAGS);
  assert.deepEqual(same.noVersions, [], 'a-2 had none in a whole list: nothing is missing');
  const more = keepVersions({ noVersions: ['Eevee'], cards: [card('a-1', 'Eevee'), card('a-3', 'Eevee')] }, old);
  assert.deepEqual(more.noVersions, ['Eevee'], 'a new card without versions');
  const twice = keepVersions({ noVersions: ['Eevee'], cards: [card('a-2', 'Eevee')] }, { ...old, noVersions: ['Eevee'] });
  assert.deepEqual(twice.noVersions, ['Eevee'], 'the older list was not whole either');
});

test('a list saved before this: only a Pokémon without a single version is suspect', () => {
  const cards = [card('a-1', 'Eevee', FLAGS), card('a-2', 'Eevee'), card('a-3', 'Mew'), { ...card('a-4', 'Abra'), cameo: ['Mew'] }];
  assert.deepEqual(gapsOf({ cards }), ['Mew']);
  assert.deepEqual(gapsOf({ cards, noVersions: [] }), [], 'asked since: not again');
  assert.equal(looksUnread([{ id: 'EN_a-1', variants: null }, { id: 'JP_1' }]), true);
  assert.equal(looksUnread([{ id: 'JP_1' }]), false, 'Japanese cards never have them here');
  assert.equal(
    looksUnread([
      { id: 'EN_a-1', variants: null },
      { id: 'EN_a-2', variants: FLAGS },
    ]),
    false,
  );
});

test('a list with gaps does not push out the whole list of another set', async () => {
  const { loadCache, saveCache, state } = await import('../js/state.js?versions=1');
  state.pokemonList = ['Mew'];
  saveCache({ cards: [card('a-3', 'Mew', FLAGS)], noVersions: [] });
  state.pokemonList = ['Eevee'];
  saveCache({ cards: [card('a-1', 'Eevee')], noVersions: ['Eevee'] });
  assert.equal(loadCache(), null);
  state.pokemonList = ['Mew'];
  assert.equal(loadCache().cards.length, 1);
  state.pokemonList = ['Eevee'];
  store.delete(CACHESTORE);
  saveCache({ cards: [card('a-1', 'Eevee')], noVersions: ['Eevee'] });
  assert.deepEqual(loadCache().noVersions, ['Eevee'], 'alone it is saved, for use without internet');
});

test('a binder list remembers that it lacks versions; an older one is judged by its cards', async () => {
  const none = [{ id: 'EN_a-1', variants: null }],
    some = [{ id: 'EN_a-2', variants: FLAGS }];
  store.set(
    TMSCACHESTORE,
    JSON.stringify([
      ['Eevee', none, 5],
      ['Mew', some, 5],
      ['Abra', none, 5, true],
      ['Onix', some, 5, false],
    ]),
  );
  const { state, saveTmsCache, flushTmsCache } = await import('../js/state.js?versions=2');
  assert.deepEqual([...state.tmsNoVersions], ['Eevee', 'Onix']);
  state.tmsNoVersions.delete('Eevee');
  saveTmsCache();
  flushTmsCache();
  assert.deepEqual(
    JSON.parse(store.get(TMSCACHESTORE)).map(e => e[3]),
    [true, true, true, false],
  );
});
