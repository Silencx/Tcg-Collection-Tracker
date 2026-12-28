// =============================================================================
// ui/mset-model.js — what one Master set is: its name, what it is made of, its languages.
// DOM-free.
//
// There are no kinds of set. A set is every card of what was put in it: Pokémon, and parts
// (api/themes-model.js): illustrators, rarities, words in the card's name. With `cameos` on it is
// also every card one of its Pokémon is in the picture of.
// =============================================================================

import { BADGE_ORDER } from '../config.js';
import { PART_KINDS } from '../api/themes-model.js';

/** @typedef {'new'|'old'|'look'|'name'|'number'} Order */
/** @typedef {{name:string, pokes:string[], parts:[string,string][], langs:string[],
 *    cameos:boolean, order:''|Order, made:number}} Mset
 *    `name` '' = called after what is in it; `order` '' = never chosen */

/** The orders of a set's cards. The first two keep the cards in their sets, under a heading. */
export const ORDERS = ['new', 'old', 'look', 'name', 'number'];

/** Is this an order of single cards, without the sets' headings? */
export const isFlat = order => ORDERS.indexOf(order) > 1;

const byLocalId = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** One set's cards by the number on them; those without one last, and two of the same stay as they were. */
export const inNumberOrder = (cards, numOf) =>
  [...cards].sort((a, b) => !numOf(a) - !numOf(b) || byLocalId.compare(numOf(a) || '', numOf(b) || ''));

/**
 * Cards by name and then number, or by number and then name. Two that are the same in both go
 * newest first, and else stay as they were.
 * @template {{name:string, num:string, date:number}} T `date` in ms, NaN when not known: last
 * @param {T[]} cards
 * @param {'name'|'number'} order
 * @returns {T[]}
 */
export function sortCards(cards, order) {
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const byName = (a, b) => collator.compare(a.name, b.name);
  const byNumber = (a, b) => !a.num - !b.num || collator.compare(a.num, b.num);
  const [first, then] = order === 'name' ? [byName, byNumber] : [byNumber, byName];
  const age = c => (Number.isNaN(c.date) ? Infinity : -c.date);
  return [...cards].sort((a, b) => first(a, b) || then(a, b) || (age(a) < age(b) ? -1 : age(a) > age(b) ? 1 : 0));
}

export const NAME_MAX = 40;
const MAX_POKES = 2000;
const MAX_PARTS = 200;
// Names come from shared links and backups too. They are only ever put on the page as text;
// this keeps out what no name has. foldName and the TCGdex filters take the rest as it is.
const VALUE_RE = /^[^<>`\p{C}]{1,60}$/u;

const isText = v => typeof v === 'string' && VALUE_RE.test(v);
const unique = (list, keyOf) => [...new Map(list.map(x => [keyOf(x), x])).values()];

export const samePart = (a, b) => a[0] === b[0] && a[1].toLowerCase() === b[1].toLowerCase();
const partKey = ([kind, value]) => `${kind}:${value.toLowerCase()}`;

export const tidyName = name =>
  String(name ?? '')
    .replace(/[<>`\p{C}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();

/** A stored, shared or restored set, with what cannot be read left out. @returns {Mset} */
export function readMset(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const list = v => (Array.isArray(v) ? v : []);
  const parts = list(r.parts).filter(p => Array.isArray(p) && PART_KINDS.includes(p[0]) && isText(p[1]));
  const langs = list(r.langs).filter(b => BADGE_ORDER.includes(b));
  return {
    name: tidyName(typeof r.name === 'string' ? r.name : ''),
    pokes: [...new Set(list(r.pokes).filter(isText))].slice(0, MAX_POKES),
    parts: unique(
      parts.map(p => [p[0], p[1]]),
      partKey,
    ).slice(0, MAX_PARTS),
    langs: Array.isArray(r.langs) ? langs : ['EN'],
    cameos: r.cameos === true,
    order: ORDERS.includes(r.order) ? r.order : '',
    made: Number(r.made) || 0,
  };
}

/** What one part is called: on its chip, and in a set's name. */
export const partLabel = ([kind, value]) => (kind === 'word' ? `“${value}” cards` : value);

const contents = set => [...set.pokes, ...set.parts.map(partLabel)];

/** What the set is made of: "Seedot, Nuzleaf and 3 more". */
export function madeOf(set, most = 3) {
  const all = contents(set);
  if (all.length <= most) return all.join(', ');
  return `${all.slice(0, most).join(', ')} and ${all.length - most} more`;
}

/** The set's name; without one, what it is made of. */
export const msetName = set => set.name || madeOf(set) || 'Empty master set';

/** The same cards asked for, in whatever order. */
export function sameContents(a, b) {
  const key = s => [...s.pokes.map(p => `poke:${p}`), ...s.parts.map(partKey), ...(s.cameos ? ['cameos'] : [])].sort().join('|');
  return key(a) === key(b);
}

/** What a stored card list was made for: another order gives other cards for a shared one. */
export const listKey = set => JSON.stringify([set.pokes, set.parts, ...(set.cameos ? ['cameos'] : [])]);
