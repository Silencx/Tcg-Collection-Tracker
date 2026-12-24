// =============================================================================
// ui/grid-height.js — how high a set's grid will be, before it is laid out.
//
// Feeds contain-intrinsic-size: with content-visibility:auto an off-screen grid counts for
// this instead of its real height, so a bad guess is a scroll bar that lies and a
// side-panel jump that lands short. DOM-free, so `node --test` covers it.
// =============================================================================

/** @param {{cards:number, cols:number, tilePx:number, gapPx:number, padPx:number}} grid */
export function estimateGridHeight({ cards, cols, tilePx, gapPx, padPx }) {
  const rows = Math.ceil(Math.max(0, cards) / Math.max(1, cols));
  return Math.round(padPx + rows * tilePx + Math.max(0, rows - 1) * gapPx);
}
