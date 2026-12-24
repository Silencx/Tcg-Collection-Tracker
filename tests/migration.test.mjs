import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { migrateCardId, migrateIdToken } from '../js/api/id-migration.js';

test('migrateCardId zero-pads an SV set id', () => {
  assert.equal(migrateCardId('sv5-163'), 'sv05-163');
});

test('migrateCardId zero-pads an SWSH local id', () => {
  assert.equal(migrateCardId('swsh11-13'), 'swsh11-013');
});

test('migrateCardId leaves an already-correct id unchanged', () => {
  assert.equal(migrateCardId('ex14-97'), 'ex14-97');
});

test('migrateIdToken leaves JP-sourced ids untouched', () => {
  const id = 'JP_jp_Shiftry_Miracle of the Desert_5';
  assert.equal(migrateIdToken(id), id);
});

test('migrateIdToken preserves the badge prefix while migrating the card id', () => {
  assert.equal(migrateIdToken('EN_sv5-163'), 'EN_sv05-163');
});

test('migrateIdToken leaves ids without a badge prefix unchanged', () => {
  assert.equal(migrateIdToken('sv5-163'), 'sv5-163');
});

test('the number is padded only in the sets that pad it', () => {
  assert.equal(migrateCardId('swsh7-5'), 'swsh7-5');
  assert.equal(migrateCardId('swsh7-005'), 'swsh7-5');     // padded by an older version
  assert.equal(migrateCardId('swsh8-100'), 'swsh8-100');
  assert.equal(migrateCardId('swsh9-5'), 'swsh9-005');
  assert.equal(migrateCardId('me1-13'), 'me01-013');
});

test('no id in the published card list is changed', () => {
  const root = new URL('../data/cat/', import.meta.url);
  let seen = 0;
  for (const lang of readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())) {
    const dir = new URL(`${lang.name}/`, root);
    for (const file of readdirSync(dir).filter(f => f.startsWith('cards-'))) {
      const data = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
      const rows = Array.isArray(data) ? data : Object.values(data).find(Array.isArray);
      for (const [set, number] of rows) {
        const id = `EN_${set}-${number}`;
        if (migrateIdToken(id) !== id) assert.fail(`${lang.name}: ${id} → ${migrateIdToken(id)}`);
        seen++;
      }
    }
  }
  assert.ok(seen > 100000, `only ${seen} cards read`);
});
