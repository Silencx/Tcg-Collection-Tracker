// The `via` marker on derived catalogue rows (js/api/catalog-model.js): every reader of
// data/cat/ rows loads a marked row like an unmarked one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCatalogShard, rowVia, rowHasScan, rowDexIds, matchCatalog, catalogSetCards } from '../js/api/catalog-model.js';
import { rowShardLetters, shardRows } from '../tools/lib/catalog.mjs';
import { catalogueSets } from '../tools/lib/gaps.mjs';
import { catalogueIndex } from '../tools/lib/jumbo.mjs';

// The language's own rows, and the same cards copied from another language's list.
const OWN = [
  ['base1', '25', 'Pikachu', 'P'],
  ['base1', '26', 'Pikachu', 'P', [25], 0],
];
const COPIED = [
  ['base1', '25', 'Pikachu', 'P', 'en'],
  ['base1', '26', 'Pikachu', 'P', [25], 0, 'ja'],
];

test('a row says which list it was copied from, or nothing', () => {
  assert.deepEqual(OWN.map(rowVia), [null, null]);
  assert.deepEqual(COPIED.map(rowVia), ['en', 'ja']);
  assert.equal(rowVia(['en', 'ja', 'en', 'P']), null, 'only what follows the category');
});

test('the marker changes nothing else a reader takes from a row', () => {
  assert.equal(readCatalogShard({ builtAt: 'x', rows: COPIED }).length, 2);
  assert.deepEqual(COPIED.map(rowHasScan), OWN.map(rowHasScan));
  assert.deepEqual(COPIED.map(rowDexIds), OWN.map(rowDexIds));
  assert.deepEqual(
    COPIED.map(r => rowShardLetters(r)),
    OWN.map(r => rowShardLetters(r)),
  );
  assert.deepEqual(shardRows(COPIED).p, COPIED, 'filed with its marker');
  assert.deepEqual(catalogueSets(COPIED, 'it'), catalogueSets(OWN, 'it'));
  assert.deepEqual(catalogueIndex(COPIED), catalogueIndex(OWN));
});

test('both modes list marked and unmarked rows; only the marked card carries `via`', () => {
  const rows = [OWN[0], COPIED[1]];
  const set = catalogSetCards([rows], 'base1', { code: 'it' });
  const { cards } = matchCatalog(new Map([['p', rows]]), ['Pikachu']);
  for (const list of [set, cards]) {
    assert.deepEqual(
      list.map(c => c.id),
      ['base1-25', 'base1-26'],
    );
    assert.equal('via' in list[0], false);
    assert.equal(list[1].via, 'ja');
  }
  assert.equal(set[1].image, null, 'the 0 still means no scan');
});
