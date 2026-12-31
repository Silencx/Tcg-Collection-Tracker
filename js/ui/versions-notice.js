// =============================================================================
// ui/versions-notice.js — when versions could not be loaded: the message, one for each list,
// and drawing a page again when they come after all.
// =============================================================================

import { escapeHtml } from './html.js';
import { record, withdraw } from './notify.js';
import { cardIdOf } from './tile.js';

const said = new Map(); // place → what it was last said for
const MAX_NAMES = 3;

/**
 * Say it, or take it back once the versions are there. The same thing is not said twice.
 * @param {string} place which list
 * @param {string[]} names what the versions are missing of; [] = nothing
 */
export function noteVersions(place, names) {
  const what = names.length > MAX_NAMES ? 'some cards' : names.join(', ');
  if ((said.get(place) || '') === what) return;
  said.set(place, what);
  const once = `versions ${place}`;
  withdraw(once);
  if (what) record(`Couldn't load the versions of ${escapeHtml(what)}. To retry: open the list again.`, 'banner-amber', { once });
}

/** Draw again with the card at the top of the screen where it was: tiles above it can come or go. */
export function keepPlace(selector, draw) {
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sticky-h')) || 0,
    y = window.scrollY,
    tiles = () => [...document.querySelectorAll(selector)];
  const tile = y > 0 && tiles().find(t => t.getBoundingClientRect().bottom > top + 8),
    was = tile && tile.getBoundingClientRect().top,
    id = tile && cardIdOf(tile);
  draw();
  if (!tile) return;
  window.scrollTo(0, y);
  const now = tiles().find(t => cardIdOf(t) === id);
  if (now) window.scrollBy(0, now.getBoundingClientRect().top - was);
}
