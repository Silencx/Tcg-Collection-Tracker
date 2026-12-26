import { test } from 'node:test';
import assert from 'node:assert/strict';
import { continuePlace, backupLine, lastResort, readPlaces, tickedIn } from '../js/ui/home-model.js';
import { startedSets, setRow, extraCards, sizeSentence } from '../js/ui/setmode-model.js';

const SETS = [
  { id: 'me01', lang: 'en' },
  { id: 'sv08', lang: 'fr' },
];

const EN = { mode: 'set', set: 'me01', lang: 'en' },
  FR = { mode: 'set', set: 'sv08', lang: 'fr' },
  MASTER = { mode: 'master' },
  BINDER = { mode: 'tms' };

test('Home continues where a card was ticked last', () => {
  assert.deepEqual(continuePlace([FR, EN], { sets: SETS }), FR);
  assert.deepEqual(continuePlace([MASTER, FR], { sets: SETS, masters: new Map([['main', 3]]) }), MASTER);
  assert.deepEqual(continuePlace([BINDER, FR], { sets: SETS, binders: new Map([['main', 1]]) }), BINDER);
});

test('the set that is open does not matter once there is a last tick', () => {
  assert.deepEqual(continuePlace([FR], { target: 'me01', sets: SETS }), FR);
});

test('a place whose ticks are all gone gives way to the one before it', () => {
  assert.deepEqual(continuePlace([BINDER, { ...EN, set: 'cleared' }, FR, EN], { sets: SETS }), FR);
  assert.deepEqual(
    continuePlace([{ ...EN, lang: 'de' }, MASTER], { sets: SETS, masters: new Map([['main', 1]]) }),
    MASTER,
    'another language is another place',
  );
});

test('ticks from before the last place was kept: the open set, the nearest set, then the checklist with ticks', () => {
  assert.deepEqual(continuePlace([], { target: 'sv08', sets: SETS, masters: new Map([['main', 5]]) }), FR);
  assert.deepEqual(continuePlace([], { target: 'gone', sets: SETS }), EN);
  assert.deepEqual(continuePlace([], { binders: new Map([['main', 2]]) }), BINDER);
  assert.deepEqual(continuePlace([], { masters: new Map([['main', 1]]), binders: new Map([['main', 2]]) }), MASTER);
  assert.deepEqual(continuePlace([FR], { masters: new Map([['main', 1]]) }), MASTER, 'and when no last place has ticks');
});

test('the last places: newest first, each once, and not without end', () => {
  assert.deepEqual(tickedIn([FR, EN, MASTER], { ...EN }), [EN, FR, MASTER]);
  let places = [];
  for (let i = 0; i < 30; i++) places = tickedIn(places, { ...EN, set: `s${i}` });
  assert.equal(places.length, 10);
  assert.equal(places[0].set, 's29');
  assert.deepEqual(lastResort([FR], EN), [FR, EN]);
  assert.deepEqual(lastResort([FR, EN], { ...FR }), [FR, EN]);
});

test('a stored last place that cannot be read is left out', () => {
  assert.deepEqual(readPlaces(null), []);
  assert.deepEqual(readPlaces({ mode: 'master' }), []);
  assert.deepEqual(readPlaces([null, 'x', { mode: 'dash' }, { mode: 'set', set: 'me01' }, FR]), [FR]);
});

test('the backup line', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  assert.match(backupLine(null, now), /not made a backup/);
  assert.match(backupLine('nonsense', now), /not made a backup/);
  assert.equal(backupLine('2026-12-25T08:00:00Z', now), 'Last backup: today.');
  assert.equal(backupLine('2026-12-24T08:00:00Z', now), 'Last backup: yesterday.');
  assert.equal(backupLine('2026-12-05T08:00:00Z', now), 'Last backup: 20 days ago.');
});

const META = {
  names: { en: { me01: 'Mega Evolution', sv08: 'Surging Sparks', x1: 'Tiny' } },
  counts: { me01: { official: 132, total: 188 }, sv08: { official: 191, total: 252 }, x1: { official: 1, total: 1 } },
};

test('started sets: nearest first, then complete, then unknown size', () => {
  const ids = ['EN_x1-1', 'EN_sv08-001', 'EN_me01-001', 'EN_me01-002', 'EN_zz9-1'];
  const rows = startedSets(ids, META);
  assert.deepEqual(
    rows.map(r => r.id),
    ['me01', 'sv08', 'x1', 'zz9'],
  );
  assert.deepEqual([rows[0].owned, rows[0].total, rows[0].left], [2, 188, 186]);
  assert.deepEqual([rows[3].total, rows[3].left, rows[3].pct], [null, null, null]);
});

test('one set in two languages is two rows, and cards we add count towards its size', () => {
  const rows = startedSets(['EN_me01-001', 'FR_me01-001'], META, extraCards([{ lang: 'fr', set: 'me01' }]));
  assert.deepEqual(rows.map(r => `${r.lang} ${r.total}`).sort(), ['en 188', 'fr 189']);
  assert.equal(setRow(META, new Map(), 'me01', 'en').left, 188);
});

test('the size of a set in a sentence', () => {
  assert.equal(
    sizeSentence({ official: 132, total: 188 }, { cards: 109, total: 188 }),
    '188 cards: 132 in the main set and 56 secret or special. 79 to go.',
  );
  assert.equal(sizeSentence({ official: 10, total: 10 }, { cards: 10, total: 10 }), '10 cards. You have them all.');
  assert.equal(sizeSentence(null, { cards: 3, total: null }), '');
});

test('each Master set is a place of its own', () => {
  const CLAY = { mode: 'master', set: 'clay' };
  assert.deepEqual(tickedIn([MASTER, EN], CLAY), [CLAY, MASTER, EN]);
  const masters = new Map([
    ['main', 2],
    ['clay', 1],
  ]);
  assert.deepEqual(continuePlace([CLAY, MASTER], { masters }), CLAY);
  assert.deepEqual(continuePlace([{ mode: 'master', set: 'deleted' }, MASTER], { masters }), MASTER);
  assert.deepEqual(continuePlace([], { masters: new Map([['main', 0], ['clay', 1]]) }), CLAY); // prettier-ignore
});

test('each binder is a place of its own', () => {
  const TRADE = { mode: 'tms', set: 'trade' };
  assert.deepEqual(tickedIn([BINDER, MASTER], TRADE), [TRADE, BINDER, MASTER]);
  assert.deepEqual(continuePlace([TRADE, BINDER], { binders: new Map([['main', 2], ['trade', 1]]) }), TRADE); // prettier-ignore
  assert.deepEqual(continuePlace([TRADE], { binders: new Map([['main', 2]]) }), BINDER);
  assert.deepEqual(continuePlace([], { binders: new Map([['trade', 1]]) }), TRADE);
});
