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

/** @typedef {{name:string, pokes:string[], parts:[string,string][], langs:string[],
 *    cameos:boolean, order:''|'new'|'old'|'look', made:number}} Mset
 *    `name` '' = called after what is in it; `order` '' = never chosen */

/** The orders of a set's cards: newest or oldest sets first, or the same picture together. */
export const ORDERS = ['new', 'old', 'look'];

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
