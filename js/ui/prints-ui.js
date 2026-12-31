// =============================================================================
// ui/prints-ui.js — how the versions of a card are shown, the same in every list.
//
//   Just the card  the icons of the versions picked for it, and none before that (syncPicks)
//   Stacked        a small round icon for each version, on the picture. A click on the card
//                  opens the window with their names (versions.js)
//   Split          the version's name on the picture (mkPrintTag)
//   List           a line for each version, with its price and a tick (mkPrintRows), and a small
//                  card that shows where it shines. The window has the same lines
//
// The rules themselves are in prints-model.js; nothing here decides what a click means.
// =============================================================================

import { printId, ticked } from './prints-model.js';
import { el } from './dom.js';

const lists = new WeakMap(); // tile → the prints it shows

/** Say which prints a tile is about; the window and the prices ask for them. */
export function setPrintsOn(tile, list) {
  lists.set(tile, list);
  // Two stamps can have the same icon: the second one on a card is a 2.
  const seen = {};
  for (const p of list) p.nth = seen[lookOf(p)] = (seen[lookOf(p)] || 0) + 1;
}
export const printsOn = tile => lists.get(tile) || [];

const LETTERS = {
  masterball: 'M',
  duskball: 'D',
  loveball: 'L',
  friendball: 'F',
  quickball: 'Q',
  'team-rocket': 'R',
  '1st-edition': '1',
  shadowless: 'S',
  jumbo: 'J',
};
const TYPES = ['normal', 'holo', 'reverse'];

// Stamps that are common enough to know by their picture.
const STAMPS = { 'set-logo': 'flag', 'player-rewards-program': 'cup', snowflake: 'snow' };

/** The icon of a version (css, --icon), some of them a drawn letter: where it shines, or what is special about it. */
function lookOf({ key = '', label = '' }) {
  const parts = key.split('.'),
    of = names => parts.map(p => names[p]).find(Boolean);
  if (of(LETTERS)) return of(LETTERS);
  if (parts.length === 1 && TYPES.includes(key)) return key;
  if (parts.includes('pokeball')) return 'ball';
  return key && (of(STAMPS) || (label.includes('pattern') ? 'spark' : 'star'));
}

/** Put it on a node (css): [data-icon] is drawn, [data-letter] is a number, as text. */
export function markIcon(node, p) {
  const look = lookOf(p);
  if (look.length > 1 && p.nth > 1) node.dataset.letter = String(p.nth);
  else if (look) node.dataset.icon = look;
}

/** Hover / screen-reader text for one print. */
export function printTitle(p) {
  return p.inferred ? `${p.label} — very likely exists (TCGdex has no reverse-holo data for this era; inferred from rarity)` : p.label;
}

export function markPrint(node, on) {
  node.classList.toggle('on', on);
  if (node.getAttribute('role') === 'checkbox') node.setAttribute('aria-checked', String(on));
}

function mkIcon(p) {
  const icon = el('span', 'picon' + (p.inferred ? ' picon-inferred' : ''));
  icon.title = printTitle(p);
  markIcon(icon, p);
  return icon;
}

/** Where a version shines: 'holo' in the picture, 'reverse' around it, 'normal' nowhere. */
export const foilOf = (key = '') => TYPES.find(t => t === key.split('.')[0]) || 'normal';

/** On a line: a small card that shows where it shines, with a sign on it for a pattern or a stamp. */
function mkMiniCard(p) {
  const card = el('span', 'pcard' + (p.inferred ? ' picon-inferred' : '')),
    sign = el('span', 'picon');
  card.dataset.foil = foilOf(p.key);
  markIcon(sign, p);
  if (sign.dataset.icon !== card.dataset.foil) card.append(sign);
  return card;
}

const FIT = 6; // icons in one row on a phone

/** Stacked: an icon for each print. Their state comes from syncPrints. */
export function mkPrintIcons(list) {
  const row = el('div', 'pchips picons');
  const fit = list.length > FIT ? FIT - 1 : list.length;
  list.forEach((p, i) => {
    const icon = mkIcon(p);
    icon.dataset.key = p.key;
    if (i >= fit) icon.classList.add('over');
    row.append(icon);
  });
  if (fit < list.length) {
    const more = el('span', 'picon more');
    more.dataset.letter = `+${list.length - fit}`;
    row.append(more);
  }
  return row;
}

/** Just the card: the icons of the versions picked for it, in colour. They come and go with the ticks. */
export function syncPicks(tile, isOn) {
  if (tile.dataset.picks === undefined) return;
  const picked = printsOn(tile).filter(p => isOn(p.key)),
    now = picked.map(p => p.key).join(' ');
  if (now === tile.dataset.picks) return;
  tile.dataset.picks = now;
  tile.querySelector('.picons')?.remove();
  if (!picked.length) {
    tile.removeAttribute('aria-description');
    return;
  }
  const row = mkPrintIcons(picked);
  for (const icon of row.children) {
    icon.classList.add('on');
    delete icon.dataset.key; // it is not there to tick (iconNodes)
  }
  tile.querySelector('.card-pic').append(row);
  tile.setAttribute('aria-description', picked.map(p => p.label).join(', '));
}

/**
 * One version on a line: a small card, name, price, tick.
 * @param {object} p @param {string} [price]
 * @param {boolean} [whole] the tick is the card's own, as it has no other version
 */
export function mkPrintRow(p, price = '', whole = false) {
  const row = el('button', whole ? 'prow prow-card' : 'prow'),
    cost = el('span', 'prow-price', price);
  row.type = 'button';
  row.setAttribute('role', 'checkbox');
  row.setAttribute('aria-checked', 'false');
  if (!whole) row.dataset.key = p.key;
  if (!p.label) row.setAttribute('aria-label', 'I have it'); // its version is not known: only the tick is there
  cost.dataset.key = p.key || '';
  if (p.key) {
    row.title = printTitle(p);
    row.append(mkMiniCard(p));
  }
  row.append(el('span', 'prow-name', p.name || p.label), cost, el('span', 'prow-tick'));
  return row;
}

const NO_AMOUNT = { 'no price': 'No price', 'not loaded': 'The price is not loaded yet' };

/** Put a price where it belongs; a ~ while it is not loaded and when there is none, never a gap. */
export function showRowPrice(out, text) {
  out.textContent = NO_AMOUNT[text] ? '~' : text;
  out.title = NO_AMOUNT[text] || '';
  out.classList.toggle('waits', text === 'not loaded');
}

/** List: a line for each print, or one for a card with a single version (`sole`, or none known). */
export function mkPrintRows(list, sole) {
  const box = el('div', 'prows');
  box.append(...(list?.length ? list.map(p => mkPrintRow(p)) : [mkPrintRow(sole || { label: '' }, '', true)]));
  return box;
}

/** What on a tile stands for one print: its icons, or its lines. */
export const iconNodes = tile => [...tile.querySelectorAll('.picon[data-key], .prow[data-key]')];

/** Bring a tile's icons or lines in line with the ticks. */
export function syncPrints(tile, isOn) {
  const nodes = iconNodes(tile);
  if (!nodes.length) return;
  let n = 0;
  for (const node of nodes) {
    const on = isOn(node.dataset.key);
    if (on) n++;
    markPrint(node, on);
  }
  tile.classList.toggle('prints-part', n < nodes.length); // see markComplete in tile.js
  if (nodes.length > 1) tile.setAttribute('aria-description', `${n} of ${nodes.length} versions`);
}

/** A stacked card is a button, so its tick is not read out. With several versions syncPrints says it. */
export function sayOwned(tile, owned) {
  if (tile.dataset.versions === 'stack' && iconNodes(tile).length < 2) tile.setAttribute('aria-description', owned ? 'Owned' : 'Missing');
}

/** The versions a tile lets you tick one by one; none on a card with one, or that is one. */
export const versionKeys = tile => (iconNodes(tile).length > 1 ? printsOn(tile).map(p => p.key) : []);

/**
 * The same for a tile whose ticks are two sets, and whether its version is unknown.
 * @param {Element} tile @param {Set<string>} prints @param {string} cardId
 * @param {string[]} keys the card's print keys
 * @param {boolean} owned whether the card itself is ticked
 */
export function syncChips(tile, prints, cardId, keys, owned) {
  const own = tile.querySelector('.prow-card');
  if (own) markPrint(own, owned);
  sayOwned(tile, owned);
  syncPicks(tile, key => prints.has(printId(cardId, key)));
  if (!iconNodes(tile).length) return;
  // The only version of a card has no tick of its own: it is the card's.
  syncPrints(tile, key => (keys.length >= 2 ? prints.has(printId(cardId, key)) : owned));
  markUnset(tile, owned && keys.length >= 2 && ticked(prints, cardId, keys) === 0);
}

/**
 * Owned, but no print recorded — the state every checklist saved before this feature
 * is in. The tile only says so when you point at it, never as an error. How many there are is
 * said once, above the cards (price-panel.js).
 */
export function markUnset(tile, unset) {
  tile.classList.toggle('prints-unset', unset);
  if (unset) tile.title = 'You have this card. Tick the version you have.';
  else tile.removeAttribute('title');
}

/** Split: the version as a word, where the icons would be. */
export function mkPrintTag(p) {
  const t = el('span', 'ptag' + (p.inferred ? ' ptag-inferred' : ''), p.name || p.label);
  t.title = printTitle(p);
  markIcon(t, p);
  const row = el('div', 'pchips ptag-row');
  row.append(t);
  return row;
}
