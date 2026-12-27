// =============================================================================
// tools/lib/en-images.mjs — which English cards without a TCGdex scan get one from
// pokemon-tcg-data, or else from Limitless TCG. Pure: no fs, no fetch; tools/en-images.mjs reads and downloads.
//
// A picture is taken only for the same card: the set, the number and the name must agree.
// One set numbers its cards another way there (NUMBERED_APART): in it a card is matched
// by its name, when each side has that name once.
// =============================================================================

import { enImageKey } from '../../js/api/card-image-model.js';
import { naturalCompare } from '../../js/api/catalog-model.js';
import { numberKey } from '../../js/api/overrides-model.js';
import { looseCard } from './tcgcsv.mjs';

// The newest set's pictures are on images.scrydex.com, which belongs to a paid service.
const HOST = 'https://images.pokemontcg.io/';
// Celebrations: Classic Collection. TCGdex: CC001…; pokemon-tcg-data: the reprinted number.
const NUMBERED_APART = new Set(['cel25cc']);
// TCGdex files the Unseen Forces Unown as a set of their own.
const PART_OF = { exu: 'ex10' };

/**
 * Sets Limitless has scans of and pokemon-tcg-data has not, or not all: our set id → its code.
 * `part` is the start of the numbers that are this set there; those are matched by name.
 * Palkia is "LV.X" there; Darkrai & Cresselia, two halves with one name, stays without.
 */
export const LIMITLESS_SETS = {
  mep: { code: 'MEP' },
  svp: { code: 'SVP' },
  mee: { code: 'MEE' },
  sve: { code: 'SVE' },
  swshp: { code: 'SP' },
  hgssp: { code: 'HSP' },
  '30th-c': { code: '30C', part: 'CC', names: { Palkia: 'Palkia LV.X' } },
};
const LIMITLESS_HOST = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/';

const printed = number => {
  try {
    return decodeURIComponent(number);
  } catch {
    return String(number);
  }
};
// "Basic Fire Energy" and "Fire Energy" are one card when the number agrees.
const nameOf = name => looseCard(name).replace(/^basic(?=.*energy$)/, '');

/** pokemon-tcg-data's cards by our set id. `match`: gaps.mjs matchPtcgSets(). */
export function ptcgCardsBySet(theirSets, theirCards, match) {
  const out = new Map();
  for (const s of theirSets || []) {
    const id = match.get(s.id);
    if (id) out.set(id, [...(out.get(id) || []), ...(theirCards.get(s.id) || [])]);
  }
  return out;
}

/**
 * @param {Array<{set:string, number:string, name:string}>} cards  ours, without a scan
 * @param {Map<string, Array<{number:string, name:string, images?:{small?:string}}>>} bySet
 * @returns {{plan: Array<{key:string, id:string, url:string}>, left: Array<{id:string, why:string}>}}
 */
export function planEnImages(cards, bySet) {
  const plan = [],
    left = [];
  const times = new Map();
  const tag = c => `${c.set}|${nameOf(c.name)}`;
  for (const c of cards) times.set(tag(c), (times.get(tag(c)) || 0) + 1);
  const sorted = [...cards].sort((a, b) => naturalCompare(a.set, b.set) || naturalCompare(a.number, b.number));
  for (const c of sorted) {
    const id = `${c.set}-${c.number}`;
    const theirs = bySet.get(PART_OF[c.set] || c.set);
    if (!theirs) {
      left.push({ id, why: 'set not in pokemon-tcg-data' });
      continue;
    }
    const number = numberKey('en', printed(c.number));
    const named = theirs.filter(t => nameOf(t.name) === nameOf(c.name));
    let hits = named.filter(t => numberKey('en', t.number) === number);
    if (!hits.length && NUMBERED_APART.has(c.set) && times.get(tag(c)) === 1) hits = named;
    if (hits.length !== 1) {
      const listed = theirs.some(t => numberKey('en', t.number) === number);
      left.push({ id, why: hits.length ? 'more than one card' : listed ? 'another name' : 'number not listed' });
      continue;
    }
    const url = hits[0].images?.small;
    if (!url?.startsWith(HOST)) {
      left.push({ id, why: url ? 'picture on another host' : 'no picture' });
      continue;
    }
    plan.push({ key: enImageKey(c.set, c.number), id, url });
  }
  return { plan, left };
}

/**
 * The same for Limitless. "SWSH301" is number 301 there.
 * @param {Array<{set:string, number:string, name:string}>} cards  ours, still without a picture
 * @param {Map<string, Array<{number:string, name:string, url:string}>>} lists  by our set id
 * @returns {Array<{key:string, id:string, url:string}>}
 */
export function planLimitlessImages(cards, lists) {
  const plan = [];
  const digits = n =>
    String(n)
      .replace(/^[A-Z]+/, '')
      .replace(/^0+(?=.)/, '');
  for (const c of cards) {
    const { part, names = {} } = LIMITLESS_SETS[c.set] || {};
    const same = t => nameOf(t.name) === nameOf(names[c.name] || c.name);
    const theirs = (lists.get(c.set) || []).filter(
      t => same(t) && (part ? t.number.startsWith(part) : digits(t.number) === digits(c.number)),
    );
    const twice = part && cards.filter(o => o.set === c.set && o.name === c.name).length > 1;
    if (theirs.length !== 1 || twice || !theirs[0].url.startsWith(LIMITLESS_HOST)) continue;
    plan.push({ key: enImageKey(c.set, c.number), id: `${c.set}-${c.number}`, url: theirs[0].url });
  }
  return plan;
}
