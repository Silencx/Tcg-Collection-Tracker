// Master sets once showed every English card in all twelve languages, so also Korean and
// Chinese cards of sets that never came out there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { LANGUAGES } from '../js/config.js';
import { printedIn } from '../js/api/printed-model.js';

const { names } = JSON.parse(readFileSync(new URL('../data/sets.json', import.meta.url), 'utf8'));
const printedLangs = (set, number) => LANGUAGES.filter(l => printedIn(l.code, set, number, names)).map(l => l.badge);

test('a card is there only in the languages that have its set', () => {
  assert.deepEqual(printedLangs('ex2', '48'), ['EN', 'DE', 'FR', 'IT'], 'Sandstorm');
  assert.deepEqual(printedLangs('ex5', '14'), ['EN', 'FR', 'IT'], 'Hidden Legends');
  assert.deepEqual(printedLangs('sv05', '003'), ['EN', 'DE', 'FR', 'ES', 'IT', 'PT'], 'Temporal Forces');
});

test('no English set exists in an Asian language', () => {
  for (const code of ['zh-Hant', 'th', 'id', 'ko', 'zh-Hans'])
    for (const set of Object.keys(names.en).filter(id => names[code][id])) assert.fail(`${code} has ${set}`);
});

test('cards of a set the language does not name', () => {
  assert.equal(printedIn('de', 'pop4', '9', names), true);
  assert.equal(printedIn('de', 'pop5', '9', names), false);
  assert.equal(printedIn('fr', 'pl4', 'AR1', names), true, 'nine of Arceus came out in French');
  assert.equal(printedIn('fr', 'pl4', '1', names), false);
});

test('without a list of sets, only the languages with the English numbers are shown', () => {
  for (const none of [undefined, {}, { de: {}, ko: {} }]) {
    assert.equal(printedIn('de', 'ex2', '48', none), true);
    assert.equal(printedIn('ko', 'ex2', '48', none), false);
    assert.equal(printedIn('en', 'ex2', '48', none), true);
  }
});
