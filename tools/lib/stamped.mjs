// =============================================================================
// tools/lib/stamped.mjs — TCGplayer's stamped prints of a card (prerelease, staff, W,
// event and set-logo stamps), as print rows for data/print-overrides.json
// (tools/stamped-prints.mjs); and, for the TCGplayer check, which products are such
// prints, so they do not count as numbers of the set their group matched.
//
// TCGplayer files many stamped prints in a promo group under the ORIGINAL card's number:
// "Arcanine - 12/99 (Prerelease) [Staff]" in its Black and White Promos is a prerelease
// staff print of Next Destinies' Arcanine, which TCGdex lists as `bw4-12`. Such a product
// is traced back to its card the way a Jumbo card is (tools/lib/jumbo.mjs: number, set
// size, name), and its notes become TCGdex's stamp words. Every note must be one: a
// product with a note we cannot spell as a TCGdex stamp ("League Cup", "Cosmos Holo") is
// left out, never written with half its stamps. TCGdex already lists many of these prints;
// only the ones it lacks get a row.
//
// Others are filed under a promo's own number: "Hawlucha - 007 (Prerelease)" is a print
// of SVP 007 (`svp-007`), traced by number and name within our promo sets. They get rows
// the same way; the TCGplayer check counts them as what they are, prints of that number.
// Pure: no fs, no fetch.
// =============================================================================

import { loose } from './tcgcsv.mjs';
import {
  JUMBO_GROUP, bareName, looseName, productFacts, traceOriginal, nameConflict, printingType, flagType,
} from './jumbo.mjs';
import { printKind } from '../../js/api/print-overrides-model.js';
import { numberKey } from '../../js/api/overrides-model.js';
import { naturalCompare } from '../../js/api/catalog-model.js';

/** TCGplayer's public price guide of a group: the proof link a row carries. */
export const PRICE_GUIDES = 'https://www.tcgplayer.com/categories/trading-and-collectible-card-games/pokemon/price-guides/';
export function priceGuide(groupName) {
  const slug = String(groupName || '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return PRICE_GUIDES + slug;
}

// A note in a TCGplayer product name → TCGdex's stamp word (variants_detailed `stamp`),
// checked against TCGdex's answers of 2026-11-27. The whole note must match.
const NOTES = [
  [/^prerelease$/i, 'pre-release'],
  [/^staff$/i, 'staff'],
  [/^w stamped$/i, 'wotc'],
  [/^city championships?$/i, 'city-championships'],
  [/^state championships?$/i, 'state-championships'],
  [/^regional championships?$/i, 'regional-championships'],
  [/^national championships?$/i, 'national-championships'],
  [/^origins game fair 2008$/i, 'origins-2008'],
  [/^toys r'? ?us promo$/i, 'toys-r-us'],
  // "World Championships 2025", "2005 World Championships", "Worlds 07": TCGdex's
  // worlds-2025 is the plain Worlds stamp; its placings (finalist, …) TCGplayer does not split.
  [/^world championships (\d{4})$/i, m => `worlds-${m[1]}`],
  [/^(\d{4}) world championships$/i, m => `worlds-${m[1]}`],
  [/^worlds (\d{2})$/i, m => `worlds-20${m[1]}`],
  // A Worlds card's placing, as TCGdex lists them next to `worlds-2005`.
  [/^champion$/i, 'champion'],
  [/^finalist$/i, 'finalist'],
  [/^semi[- ]finalist$/i, 'semi-finalist'],
  [/^quarter[- ]finalist$/i, 'quarter-finalist'],
  [/^top (?:8|eight)$/i, 'top-eight'],
  [/^top (?:16|sixteen)$/i, 'top-sixteen'],
  [/^top (?:32|thirty-two)$/i, 'top-thirty-two'],
  [/^(north america|latin america|europe) international championships?$/i, m => `international-championship-${m[1].toLowerCase().replace(' ', '-')}`],
];
// Notes that are part of the card's name, or add nothing to its stamps ("Participation"
// is the plain Worlds print).
const NAME_NOTES = [/^delta species$/i, /^team plasma$/i, /^participation$/i];
const WORLDS = /^worlds-\d{4}$/;
// Stamps that say who got the card, not at which event: alone, they name no print.
const ONLY_WHO = new Set(['staff', 'champion', 'finalist', 'semi-finalist', 'quarter-finalist', 'top-eight', 'top-sixteen', 'top-thirty-two']);
// TCGplayer's "Prerelease" is TCGdex's `set-logo` on many cards (the prerelease promo of
// the Sword & Shield and Scarlet & Violet eras bears the set's logo): a print TCGdex lists
// that way is the same print.
// TCGdex writes the W stamp `wotc` on most cards and `w-promo` on one.
const SAME_STAMP = { 'pre-release': 'set-logo', wotc: 'w-promo' };
// "XY Evolutions Prerelease": a set's name, maybe after its era's letters.
const ERA = /^(?:xy|sm|swsh|sv|bw|dp|hgss|me|ex)\s+/i;

/**
 * The stamp a note names, or null. `setNames`: loose() names of our sets, for
 * "Silver Tempest Stamped" (TCGdex's `set-logo`) and "XY Evolutions Prerelease".
 */
export function noteStamp(note, setNames = new Set()) {
  const n = String(note || '').trim();
  for (const [re, stamp] of NOTES) {
    const m = re.exec(n);
    if (m) return typeof stamp === 'function' ? stamp(m) : stamp;
  }
  const isSet = s => setNames.has(loose(s)) || setNames.has(loose(s.replace(ERA, '')));
  let m = /^(.+?)\s+prerelease$/i.exec(n);
  if (m && isSet(m[1])) return 'pre-release';
  m = /^(.+?)\s+stamp(?:ed)?$/i.exec(n);
  if (m && isSet(m[1])) return 'set-logo';
  return null;
}

/**
 * A product name's stamps, in TCGdex's order (`staff` last): { stamps } when every note
 * is a stamp or part of the name and one at least is a stamp; { unknown: note } when a
 * stamp note sits next to one we cannot spell; null when no note is a stamp.
 */
export function stampsOf(name, setNames = new Set()) {
  const notes = [...String(name || '').matchAll(/\(([^)]*)\)|\[([^\]]*)\]/g)].map(m => (m[1] ?? m[2]).trim());
  const stamps = [];
  let unknown = null;
  for (const n of notes) {
    if (NAME_NOTES.some(re => re.test(n))) continue;
    const s = noteStamp(n, setNames);
    if (!s) { unknown ??= n; continue; }
    if (!stamps.includes(s)) stamps.push(s);
  }
  if (!stamps.length) return null;
  if (unknown) return { unknown };
  return { stamps: [...stamps.filter(s => s !== 'staff'), ...stamps.filter(s => s === 'staff')] };
}

/** Our promo sets ("SVP Black Star Promos"), from data/sets.json `names.en`. */
export function promoSetsOf(names = {}) {
  return new Set(Object.entries(names).filter(([, n]) => /\bpromos?\b/i.test(n)).map(([id]) => id));
}

const ORIGINAL = /^[A-Za-z0-9]+\/\d+$/;
const PROMO_NUMBER = /^[A-Za-z]{0,6}\d+[A-Za-z]?$/;

/** The one card of our promo sets with this number and name, or why there is none. */
function tracePromo({ number, name }, index, promoSets) {
  const want = looseName(bareName(name));
  const named = (index.get(numberKey('en', number)) || [])
    .filter(c => promoSets.has(c.set) && want && looseName(c.name) === want);
  if (named.length === 1) return { card: named[0] };
  return { reason: named.length ? `${named.length} promo cards of ours match` : 'no promo card of ours with this number and name' };
}

/**
 * Whether a product is a stamped print of one card of ours: filed under the original
 * card's number ("Arcanine - 12/99 (Prerelease)"), or under a promo's own number
 * ("Hawlucha - 007 (Prerelease)", `promo: true`), which is a card of our promo sets.
 * @param {object} product  a TCGCSV product
 * @param {string} groupName  its TCGplayer group
 * @param {Map} index  jumbo.mjs catalogueIndex()
 * @param {object} opts.counts  data/sets.json `counts`
 * @param {Set<string>} opts.setNames  loose() names of our sets
 * @param {Set<string>} opts.promoSets  promoSetsOf(): our promo sets
 * @returns {null|{card:string, stamp:string[], promo?:true}|{reason:string, near?:object}} null: not a
 *   stamped print of ours to judge (no stamp note, no card number, the Jumbo group)
 */
export function stampedPrintOf(product, groupName, index, { counts = {}, setNames = new Set(), promoSets = new Set() } = {}) {
  const f = productFacts(product);
  // "Buck's Training - 130/146 (Prerelease)" with only 130 as its number.
  const inName = /(?:^|\s)(\d+\/\d+)(?=\s|$|[([])/.exec(f.name)?.[1];
  const number = inName && inName.startsWith(`${f.number}/`) ? inName : f.number;
  const original = ORIGINAL.test(number);
  if (!original && !(promoSets.size && PROMO_NUMBER.test(number))) return null;
  const st = stampsOf(f.name, setNames);
  if (!st) return null;
  if (groupName === JUMBO_GROUP) return null;
  if (/alternate art/i.test(`${groupName} ${f.name}`)) return { reason: 'alternate art: a card of its own, not a print' };
  if (st.unknown) return { reason: `"${st.unknown}" is no TCGdex stamp we know` };
  if (st.stamps.every(s => ONLY_WHO.has(s))) return { reason: `${st.stamps.join(' and ')} alone: the event it is for is not in the name` };
  if (!original) {
    const t = tracePromo({ number, name: f.name }, index, promoSets);
    return t.card ? { card: `${t.card.set}-${t.card.number}`, stamp: st.stamps, promo: true } : { reason: t.reason };
  }
  // "Gigalith 53/98 (Prerelease)": the number again, with no dash before it.
  const t = traceOriginal({ number, name: f.name.replace(/\s+\d+\/\d+(?=\s*(?:[([]|$))/, '') }, index, { counts });
  if (!t.card) return t;
  return { card: `${t.card.set}-${t.card.number}`, stamp: st.stamps };
}

/** A TCGdex print's kind, as print-overrides-model compares them. */
const tcgdexKind = v => printKind({
  subtype: v?.subtype || undefined, foil: v?.foil || undefined,
  size: v?.size && v.size !== 'standard' ? v.size : undefined, stamp: v?.stamp || undefined,
});

/**
 * Print rows for the stamped prints TCGdex lacks; the ones it lists (`covered`); and the
 * rest with a reason, for a person.
 * @param {{name:string, products:object[]}[]} groups  TCGplayer groups with their products
 * @param {Map} index  jumbo.mjs catalogueIndex()
 * @param {Map<number, string[]>} opts.printings  product id → TCGplayer printings
 * @param {Map<string, {flags:object, prints:object[]}>} opts.tcgdex  card id → TCGdex's
 *   flags and variants_detailed
 * @returns {{rows:object[], covered:string[], left:{group:string, number:string, name:string, reason:string}[],
 *   conflicts:object[]}}  `conflicts`: entries for tools/lib/conflicts.mjs
 */
export function stampedPrintRows(groups, index, { counts = {}, setNames = new Set(), promoSets = new Set(), printings = new Map(), tcgdex = new Map(), issue } = {}) {
  const found = [];
  for (const g of groups || []) {
    for (const p of g.products || []) {
      const s = stampedPrintOf(p, g.name, index, { counts, setNames, promoSets });
      if (s) found.push({ group: g.name, facts: productFacts(p), ...s });
    }
  }
  found.sort((a, b) => naturalCompare(a.facts.number, b.facts.number) || (a.facts.name < b.facts.name ? -1 : a.facts.name > b.facts.name ? 1 : 0));
  const rows = [], left = [], conflicts = [], covered = new Set(), done = new Set();
  const leave = (x, reason) => left.push({ group: x.group, number: x.facts.number, name: x.facts.name, reason });
  for (const x of found) {
    if (!x.card) {
      leave(x, x.reason);
      if (x.near) conflicts.push(nameConflict(x.near, x.facts.name.replace(/\s+\d+\/\d+(?=\s*(?:[([]|$))/, '')));
      continue;
    }
    const td = tcgdex.get(x.card);
    if (!td) { leave(x, `TCGdex did not answer for ${x.card}`); continue; }
    const kind = printKind({ stamp: x.stamp });
    const key = `${x.card}|${kind}`;
    // TCGdex's own spellings of the same print: `set-logo` for "Prerelease", and a
    // prerelease staff print as `staff` alone next to its `set-logo` print.
    const kinds = new Set([kind, printKind({ stamp: x.stamp.map(s => SAME_STAMP[s] || s) })]);
    const bare = x.stamp.filter(s => !SAME_STAMP[s]);
    if (bare.length && bare.length < x.stamp.length) kinds.add(printKind({ stamp: bare }));
    // A product name seldom says the foil ("Cosmos"): a TCGdex print with one is the same.
    if ((td.prints || []).some(v => kinds.has(tcgdexKind(v)) || kinds.has(tcgdexKind({ ...v, foil: null })))) { covered.add(key); continue; }
    // TCGdex and TCGplayer do not always agree on a Worlds card's year: where TCGdex lists
    // stamped prints of the card, it spells them its own way, and we add none.
    if (x.stamp.some(s => WORLDS.test(s)) && (td.prints || []).some(v => v?.stamp?.length)) {
      const at = x.card.lastIndexOf('-');
      conflicts.push({ lang: 'en', set: x.card.slice(0, at), number: x.card.slice(at + 1), what: 'stamp',
        ours: td.prints.flatMap(v => (v?.stamp?.length ? [v.stamp.join('+')] : [])), theirs: x.stamp.join('+') });
      leave(x, `TCGdex lists other stamped prints of ${x.card}`); continue;
    }
    if (done.has(key)) continue;   // a second product of one print (another printing)
    done.add(key);
    const type = printingType(printings.get(x.facts.id)) || flagType(td.flags) || 'normal';
    rows.push({ lang: 'en', card: x.card, type, stamp: x.stamp, source: priceGuide(x.group), issue });
  }
  return { rows, covered: [...covered].sort(), left, conflicts };
}
