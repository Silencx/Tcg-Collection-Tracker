// =============================================================================
// ui/demo-cards.js — example cards to try a tick on: the first setup and Home's first page.
// They are the app's own tiles, so they look and work as a list does. Nothing is saved.
// =============================================================================

import { applyCard, applyPrint, printId } from './prints-model.js';
import { langColor, mkArt, mkTile, onTiles, syncTile, tilesOfCard } from './tile.js';

/** The versions the examples have. */
export const DEMO_VERSIONS = [
  { key: 'normal', short: 'N', label: 'Normal' },
  { key: 'reverse', short: 'RH', label: 'Reverse holo' },
];

/** @param {string} at the scan's place at TCGdex: 'sv/sv05/003' */
export const demoScan = at => `https://assets.tcgdex.net/en/${at}/low.webp`;

/**
 * Fill `box` with example tiles.
 * @param {HTMLElement} box
 * @param {{name:string, num:string, setName:string, at:string, more?:object}[]} cards
 *   `more`: what mkTile takes besides, such as `chips` or `print`. Two with the same `at` are one card
 * @param {string[]} [ticked] ids of the tiles that are ticked to begin with: `at`, or `at#version`
 */
export function demoTiles(box, cards, ticked = []) {
  const book = { cards: new Set(), prints: new Set(), keysOf: () => DEMO_VERSIONS.map(v => v.key), on: 'done' };
  for (const id of ticked) {
    book.cards.add(id.split('#')[0]);
    if (id.includes('#')) book.prints.add(id);
  }
  for (const { name, num, setName, at, more } of cards) {
    const shown = { cardId: at, name, native: null, setName, localId: num, badge: 'EN', color: langColor('EN') };
    const tile = mkTile({ ...shown, art: mkArt(shown, [demoScan(at)]), label: name, ...more });
    syncTile(tile, book);
    box.append(tile);
  }
  onTiles(box, '.card', {
    book,
    toggle(tile, id, key) {
      if (key) applyPrint(book.cards, book.prints, id, key, !book.prints.has(printId(id, key)), book.keysOf(id));
      else applyCard(book.cards, book.prints, id, !book.cards.has(id));
      tilesOfCard(tile).forEach(t => syncTile(t, book));
    },
    restore: () => {},
  });
}
