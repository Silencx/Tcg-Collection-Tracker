import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateGridHeight } from '../js/ui/grid-height.js';

const height = (cards, cols = 7) => estimateGridHeight({ cards, cols, tilePx: 300, gapPx: 10, padPx: 16 });

test('one row of tiles is a tile and the padding', () => {
  assert.equal(height(1), 316);
  assert.equal(height(7), 316);
});

test('every further row adds a tile and a gap', () => {
  assert.equal(height(8), 316 + 310);
  assert.equal(height(15), 316 + 2 * 310);
  assert.equal(height(3, 1), 316 + 2 * 310);
});

test('no cards, or no columns yet, is still a number', () => {
  assert.equal(height(0), 16);
  assert.ok(Number.isFinite(height(10, 0)));
});
