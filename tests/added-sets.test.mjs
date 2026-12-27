// The sets TCGdex does not have (js/api/added-sets.js), with their cards in data/overrides.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADDED_SETS, withAddedSets } from '../js/api/added-sets.js';
import { readOverrides } from '../js/api/overrides-model.js';
import { extraCards, setSize } from '../js/ui/setmode-model.js';

const read = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const sets = read('data/sets.json');
const rows = readOverrides(read('data/overrides.json'));

// Offline but for data/, as when TCGdex is down or does not know the set.
globalThis.fetch = async url => {
  if (!String(url).startsWith('file:')) throw new Error('no network');
  try {
    const text = readFileSync(new URL(url), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  } catch {
    return { ok: false, status: 404, json: async () => null };
  }
};
const { getCards, getSetCards, getSetMeta } = await import('../js/api/router.js');

test('every added set that TCGdex still lacks has all its cards, numbered from 1', () => {
  for (const set of ADDED_SETS) {
    if (sets.names.en[set.id]) continue;
    const numbers = rows.filter(r => r.set === set.id).map(r => Number(r.number));
    assert.deepEqual(
      numbers.sort((a, b) => a - b),
      Array.from({ length: set.cards }, (_, i) => i + 1),
      set.name,
    );
    assert.ok(
      sets.series.en.some(s => s.id === set.serie),
      `${set.name}: series ${set.serie}`,
    );
  }
});

test('what TCGdex says about a set wins from ours', () => {
  const meta = withAddedSets({ names: { en: { clv: 'Theirs' } }, dates: { clv: '2020-01-01' }, counts: {}, setSeries: {} });
  assert.equal(meta.names.en.clv, 'Theirs');
  assert.equal(meta.dates.clv, '2020-01-01');
  assert.equal(meta.counts.clv, undefined);
  assert.equal(meta.names.en.clc, 'Trading Card Game Classic (Charizard)');
  const none = { names: {} };
  assert.equal(withAddedSets(none), none, 'no answer stays no answer');
});

test('its size counts its cards once', () => {
  const meta = withAddedSets(sets);
  assert.equal(setSize(meta.counts['2026me'], extraCards(rows).get('en 2026me')), 15);
});

test('the set opens with its cards in order, and only in English', async () => {
  const { cards, set } = await getSetCards('clc');
  assert.equal(cards.length, 34);
  assert.deepEqual(
    cards.slice(0, 3).map(c => c.name),
    ['Charmander', 'Charmeleon', 'Charizard'],
  );
  assert.deepEqual([set.name, set.releaseDate, set.count.total], ['Trading Card Game Classic (Charizard)', '2023-11-17', 34]);
  await assert.rejects(getSetCards('clc', { lang: 'de' }));
  await assert.rejects(getSetCards('no-such-set'));
});

test('a master set has them, with the name and date of the set', async () => {
  const { cards } = await getCards(['Pikachu'], { variants: false });
  const ids = cards.map(c => c.id);
  assert.ok(ids.includes('2026me-4') && ids.includes('clc-008'));
  const meta = await getSetMeta({ setIds: ['clc', '2026me'] });
  assert.equal(meta.source, 'snapshot', 'no live request for a date');
  assert.equal(meta.names.en['2026me'], "McDonald's Collection 2026");
});
