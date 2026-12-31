// =============================================================================
// tools/lib/jp-versions.mjs — which versions of a Japanese card are certain. Pure;
// tools/build-jp-versions.mjs reads the files and asks TCGdex.
//
// The rule: a card gets versions only when two sources say the same.
//   patterns    TCGdex's reverse holos against the rows PokéWallet has for the same number
//               ("Master Ball Pattern"), which come from TCGplayer's products. The two lists
//               have to be equal: a card with one version in doubt gets none.
//   1st Edition TCGdex's 1st Edition and Unlimited cards, in the sets of EDITION_SETS only.
// The Pokémon has to be the same on both sides, so a number that is off by one is noticed.
//
// Left out on purpose (2026-12-31): sets where TCGdex lists one version of every card and
// TCGplayer also a reverse holo (GX Ultra Shiny, Tag All Stars), or where TCGdex has none
// (Shiny Star V), and the e-Card, VS and web sets, where the two disagree about Unlimited.
// =============================================================================

import { readPrint } from '../../js/api/variants.js';

/**
 * The sets that came out both as 1st Edition and as Unlimited, by key. Compared by hand on
 * 2026-12-31: TCGplayer sells cards of both in each of them. Its finishes also agree with
 * TCGdex's on every card but those that `versionsOf` leaves out for their rarity.
 */
export const EDITION_SETS = new Set([
  'adv-expansion-pack',
  'flight-of-legends',
  'clash-of-the-blue-sky',
  'rocket-gang-strikes-back',
  'golden-sky-silvery-ocean',
  'mirage-forest',
  'holon-research-tower',
  'holon-phantom',
  'miracle-crystal',
  'offense-and-defense-of-the-furthest-ends',
]);

/** A PokéWallet print → the reverse holo it is, in TCGdex's words ('' = without a pattern). */
const PATTERNS = {
  'Mirror Holofoil': '',
  'Mirror Foil': '',
  'Reverse Holofoil': '',
  'Energy Symbol Pattern': 'energy',
  'Poke Ball Pattern': 'pokeball',
  'Friend Ball Pattern': 'friendball',
  'Love Ball Pattern': 'loveball',
  'Dusk Ball Pattern': 'duskball',
  'Quick Ball Pattern': 'quickball',
  'Team Rocket Pattern': 'team-rocket',
  'Master Ball Pattern': 'masterball',
};
const ORDER = Object.values(PATTERNS); // the order a card shows them in

/**
 * The patterns of every number that has its plain card and a pattern in the Japanese list.
 * @param {Array[]} rows data/jp-cat/ rows [setKey, number, name, print, numKey]
 * @returns {Map<string, Set<string>>} `${setKey}_${numKey}` → patterns
 */
export function listedPatterns(rows) {
  const out = new Map();
  for (const [set, , , print, key] of rows) {
    if (!(print in PATTERNS)) continue;
    const at = `${set}_${key.split('--')[0]}`;
    (out.get(at) || out.set(at, new Set()).get(at)).add(PATTERNS[print]);
  }
  const plain = new Set(rows.filter(r => !r[3]).map(r => `${r[0]}_${r[4]}`));
  return new Map([...out].filter(([at]) => plain.has(at)));
}

const isPlain = p => !p.subtype && !p.stamp && !p.foil && !p.size;
const isFirst = p => p.stamp?.join() === '1st-edition' && !p.subtype && !p.foil && !p.size;
const isUnlimited = p => p.subtype === 'unlimited' && !p.stamp && !p.foil && !p.size;

/**
 * @param {object|null} d TCGdex's detail of the card
 * @param {{dex:number[], patterns?:Set<string>, editions?:boolean}} card what our list says:
 *   the Pokémon in its name, its patterns, and whether its set is one of EDITION_SETS
 * @returns {{prints:object[]}|{why:string}} its versions, or why it gets none
 */
export function versionsOf(d, { dex, patterns, editions = false }) {
  if (!d) return { why: 'not at TCGdex' };
  if (d.category !== 'Pokemon' || !d.dexId?.some(n => dex.includes(n))) return { why: 'another Pokémon, or none named' };
  const all = (d.variants_detailed || []).map(v => readPrint(v, d.set?.id)).filter(Boolean),
    reverse = all.filter(p => p.type === 'reverse'),
    base = all.filter(p => p.type !== 'reverse');
  if (!base.length || base.some(p => !['normal', 'holo'].includes(p.type) || p.type !== base[0].type))
    return { why: 'its finish is unclear' };
  // TCGdex has holo rares of 2004-2006 as normal cards; TCGplayer has them as holo.
  if (base[0].type === 'normal' && /holo/i.test(d.rarity || '')) return { why: 'a holo rare listed as normal' };

  if (editions) {
    const first = base.find(isFirst),
      unlimited = base.find(isUnlimited);
    return first && unlimited && all.length === 2
      ? { prints: [first, unlimited] }
      : { why: 'other versions than 1st Edition and Unlimited' };
  }
  const theirs = reverse.map(p => p.foil || '');
  if (!theirs.length) return { why: 'only TCGplayer has a reverse holo' };
  const same = theirs.length === patterns.size && new Set(theirs).size === theirs.length && theirs.every(f => patterns.has(f));
  if (!same || base.length !== 1 || !isPlain(base[0]) || reverse.some(p => p.subtype || p.stamp || p.size))
    return { why: 'the two lists differ' };
  return { prints: [base[0], ...reverse.sort((a, b) => ORDER.indexOf(a.foil || '') - ORDER.indexOf(b.foil || ''))] };
}

const wordsOf = prints => JSON.stringify(prints);

/** data/jp-versions.json → card (`${setKey}_${numKey}`) → its versions. */
export function readPublished(json) {
  const out = new Map();
  for (const [set, byKind] of Object.entries(json?.sets || {}))
    for (const [kind, cards] of Object.entries(byKind)) for (const num of cards.split(' ')) out.set(`${set}_${num}`, json.kinds[kind]);
  return out;
}

/**
 * What to publish: a card keeps every version it was published with, because ticks name
 * them. It can only get more. Anything else is for a person to look at.
 * @returns {{cards:Map<string, object[]>, differs:string[]}}
 */
export function mergeVersions(published, found) {
  const cards = new Map(published),
    differs = [];
  for (const [card, prints] of found) {
    const had = published.get(card),
      now = new Set(prints.map(p => wordsOf(p)));
    if (!had || had.every(p => now.has(wordsOf(p)))) cards.set(card, prints);
    else differs.push(card);
  }
  return { cards, differs };
}

/** The file's body (js/api/jp-versions-model.js says what is in it), in a fixed order. */
export function versionsBody(cards) {
  const byWords = new Map();
  for (const [card, prints] of cards) (byWords.get(wordsOf(prints)) || byWords.set(wordsOf(prints), []).get(wordsOf(prints))).push(card);
  const kinds = [...byWords.keys()].sort(),
    sets = {};
  const inOrder = [...cards.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const card of inOrder) {
    const at = card.lastIndexOf('_'),
      kind = kinds.indexOf(wordsOf(cards.get(card))),
      set = (sets[card.slice(0, at)] ||= {});
    set[kind] = set[kind] ? `${set[kind]} ${card.slice(at + 1)}` : card.slice(at + 1);
  }
  return { schemaVersion: 1, builtAt: null, kinds: kinds.map(k => JSON.parse(k)), sets };
}
