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
// size, name), and its notes become TCGdex's stamp and foil words. Every note must be one:
// a product with a note we cannot spell as TCGdex does ("League Cup") is left out, never
// written with half its stamps. In a product line that is no set (Prize Pack, World
// Championship Decks) the line says part of it: tools/lib/product-lines.mjs. TCGdex already lists many of these prints;
// only the ones it lacks get a row.
//
// Others are filed under a promo's own number: "Hawlucha - 007 (Prerelease)" is a print
// of SVP 007 (`svp-007`), traced by number and name within our promo sets. They get rows
// the same way; the TCGplayer check counts them as what they are, prints of that number.
// Pure: no fs, no fetch.
// =============================================================================

import { loose } from './tcgcsv.mjs';
import { JUMBO_GROUP, bareName, looseName, productFacts, traceOriginal, nameConflict, printingType, flagType } from './jumbo.mjs';
import { playerStamp, productLine } from './product-lines.mjs';
import { printKind } from '../../js/api/print-overrides-model.js';
import { numberKey } from '../../js/api/overrides-model.js';
import { naturalCompare } from '../../js/api/catalog-model.js';

/** TCGplayer's public price guide of a group: the proof link a row carries. */
export const PRICE_GUIDES = 'https://www.tcgplayer.com/categories/trading-and-collectible-card-games/pokemon/price-guides/';
export function priceGuide(groupName) {
  const slug = String(groupName || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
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
  [/^toys r'? ?us(?: promo)?$/i, 'toys-r-us'],
  [/^1st place$/i, '1st-place'],
  [/^2nd place$/i, '2nd-place'],
  [/^3rd place$/i, '3rd-place'],
  [/^4th place$/i, '4th-place'],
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
  [
    /^(north america|latin america|europe) international championships?$/i,
    m => `international-championship-${m[1].toLowerCase().replace(' ', '-')}`,
  ],
];
// Notes that name a foil: TCGdex's word (variants_detailed `foil`), and the print's type
// where the note gives it.
const FOILS = [
  [/^reverse cosmos? (?:holo|foil)$/i, { foil: 'cosmos', type: 'reverse' }],
  [/^cosmos? (?:holo|holofoil|foil)$/i, { foil: 'cosmos' }],
  [/^cracked ice(?: holo)?$/i, { foil: 'cracked-ice' }],
];
// Notes that are part of the card's name, or add nothing to its stamps ("Participation"
// is the plain Worlds print).
const NAME_NOTES = [
  /^delta species$/i,
  /^team plasma$/i,
  /^participation$/i,
  /^(?:ghetsis|cyrus|lysandre|giovanni|corbeau)$/i,
  /^professor (?!program)\p{L}+$/iu,
];
const WORLDS = /^worlds-\d{4}$/;
// Stamps that say who got the card, not at which event: alone, they name no print.
const ONLY_WHO = new Set([
  'staff',
  '1st-place',
  '2nd-place',
  '3rd-place',
  '4th-place',
  'champion',
  'finalist',
  'semi-finalist',
  'quarter-finalist',
  'top-eight',
  'top-sixteen',
  'top-thirty-two',
]);
// TCGplayer's "Prerelease" is TCGdex's `set-logo` on many cards (the prerelease promo of
// the Sword & Shield and Scarlet & Violet eras bears the set's logo): a print TCGdex lists
// that way is the same print.
// TCGdex writes the W stamp `wotc` on most cards and `w-promo` on one.
const SAME_STAMP = { 'pre-release': 'set-logo', wotc: 'w-promo' };
// Foils that are a league, player reward or professor print at TCGdex.
const LEAGUE_FOILS = new Set(['league', 'player-reward', 'professor-program']);
// "XY Evolutions Prerelease": a set's name, maybe after its era's letters.
const ERA = /^(?:xy|sm|swsh|sv|bw|dp|hgss|me|ex|dppt|pl|wotc)\s+/i;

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
 * A product name's stamps, in TCGdex's order (`staff` last), and its foil:
 * { stamps, foil?, type?, size? } when every note is a stamp, a foil or part of the name and
 * one at least is a stamp or a foil; { unknown: note } when such a note sits next to one we
 * cannot spell; null when no note is either.
 * @param {object} [line]  the product line (product-lines.mjs) the product is in
 * @param {string} [set]  the set of the card it is a print of, for the line's era rules
 */
export function stampsOf(name, setNames = new Set(), line = null, set = '') {
  let notes = [...String(name || '').matchAll(/\(([^)]*)\)|\[([^\]]*)\]/g)].map(m => (m[1] ?? m[2]).trim());
  const stamps = [...(line?.stamp || [])];
  const extra = line?.size ? { size: line.size } : {};
  let unknown = null;
  const add = s => {
    if (!stamps.includes(s)) stamps.push(s);
  };
  if (line?.player) {
    if (!notes.length) return { unknown: 'no player' };
    add(playerStamp(notes.at(-1)));
    notes = notes.slice(0, -1);
  }
  let needsPlace = false;
  for (const n of notes) {
    if (NAME_NOTES.some(re => re.test(n))) continue;
    const rule = line?.notes?.find(([re, , sets]) => re.test(n) && (!sets || sets.test(set)))?.[1];
    if (rule) {
      if (rule.stamp) add(rule.stamp);
      if (rule.foil) extra.foil = rule.foil;
      if (rule.placed) needsPlace = true;
      if (!rule.skip) extra.viaLine = true;
      continue;
    }
    if (line?.deck && deckNote(n, setNames)) continue;
    const foil = FOILS.find(([re]) => re.test(n))?.[1];
    if (foil) {
      Object.assign(extra, foil);
      continue;
    }
    const s = line?.closed ? null : noteStamp(n, setNames);
    if (s) add(s);
    else unknown ??= n;
  }
  if (!stamps.length && !extra.foil) return null;
  if (needsPlace && !stamps.some(s => /-place$/.test(s))) unknown ??= 'League Challenge';
  if (unknown) return { unknown };
  return { stamps: [...stamps.filter(s => s !== 'staff'), ...stamps.filter(s => s === 'staff')], ...extra };
}

/** Does a theme deck product's note say no more than "Non-Holo" or its set ("XY BREAKthrough")? */
const deckNote = (n, setNames) =>
  /^non-holo$/i.test(n) || NAME_NOTES.some(re => re.test(n)) || setNames.has(loose(n)) || setNames.has(loose(n.replace(ERA, '')));
const plainDeckCard = (name, setNames) =>
  [...name.matchAll(/\(([^)]*)\)|\[([^\]]*)\]/g)].every(m => deckNote((m[1] ?? m[2]).trim(), setNames));

/** Our promo sets ("SVP Black Star Promos"), from data/sets.json `names.en`. */
export function promoSetsOf(names = {}) {
  return new Set(
    Object.entries(names)
      .filter(([, n]) => /\bpromos?\b/i.test(n))
      .map(([id]) => id),
  );
}

const ORIGINAL = /^[A-Za-z0-9]+\/\d+$/;
const PROMO_NUMBER = /^[A-Za-z]{0,6}\d+[A-Za-z]?$/;

/** The one card of our promo sets with this number and name, or why there is none. */
function tracePromo({ number, name }, index, promoSets) {
  const want = looseName(bareName(name));
  const named = (index.get(numberKey('en', number)) || []).filter(c => promoSets.has(c.set) && want && looseName(c.name) === want);
  if (named.length === 1) return { card: named[0] };
  return { reason: named.length ? `${named.length} promo cards of ours match` : 'no promo card of ours with this number and name' };
}

// "Gigalith 53/98 (Prerelease)": the number again, with no dash before it.
const cleanName = name => name.replace(/\s+\d+\/\d+(?=\s*(?:[([]|$))/, '');

/**
 * Whether a product is a stamped or foil print of one card of ours: filed under the
 * original card's number ("Arcanine - 12/99 (Prerelease)"), or under a promo's own number
 * ("Hawlucha - 007 (Prerelease)", `promo: true`), which is a card of our promo sets.
 * @param {object} product  a TCGCSV product
 * @param {string} groupName  its TCGplayer group
 * @param {Map} index  jumbo.mjs catalogueIndex()
 * @param {object} opts.counts  data/sets.json `counts`
 * @param {Set<string>} opts.setNames  loose() names of our sets
 * @param {Set<string>} opts.promoSets  promoSetsOf(): our promo sets
 * @param {Set<string>} opts.linePromos  the same, for product lines only: a promo's number
 *   in a line is never a number of that line (default: promoSets)
 * @param {Set<string>} opts.words  the stamps TCGdex uses (product-lines.mjs stampWords): a
 *   World Championship player outside it is left out. Without it every player passes.
 * @returns {null|{card:string, stamp:string[], foil?:string, type?:string, size?:string,
 *   viaLine?:true, plain?:true, own?:true, promo?:true}|{reason:string, near?:object}} null: not a print of
 *   ours to judge (no note we read, no card number, the Jumbo group). `plain`: a theme deck
 *   card, a print only if it lacks the card's holo foil. `own`: the card itself.
 *   `viaLine`: a line's rule read a note, which is weaker evidence than the note itself.
 */
export function stampedPrintOf(
  product,
  groupName,
  index,
  { counts = {}, setNames = new Set(), promoSets = new Set(), linePromos = promoSets, words = null } = {},
) {
  if (groupName === JUMBO_GROUP) return null;
  const f = productFacts(product);
  const line = productLine(groupName);
  // "Buck's Training - 130/146 (Prerelease)" with only 130 as its number.
  const inName = /(?:^|\s)(\d+\/\d+)(?=\s|$|[([])/.exec(f.name)?.[1];
  const number = inName && inName.startsWith(`${f.number}/`) ? inName : f.number;
  const original = ORIGINAL.test(number);
  const promos = line ? linePromos : promoSets;
  if (!original && !(promos.size && PROMO_NUMBER.test(number))) return null;
  const trace = () => {
    const find = name => (original ? traceOriginal({ number, name }, index, { counts }) : tracePromo({ number, name }, index, promos));
    const t = find(cleanName(f.name));
    if (t.card || !/\[/.test(f.name)) return t;
    // "Professor's Research [Professor Juniper]": the bracket is part of our name.
    const whole = find(cleanName(f.name).replace(/\[(\p{L}[^\]]*)\]/gu, '$1'));
    return whole.card ? whole : t;
  };
  if (line?.own) {
    const t = trace();
    return t.card ? { card: `${t.card.set}-${t.card.number}`, stamp: [], own: true } : null;
  }
  // A line's words can depend on the card's era, so it is traced first.
  let t = line ? trace() : null;
  const st = stampsOf(f.name, setNames, line, t?.card?.set);
  if (!st) {
    if (!line?.deck || !t.card || !plainDeckCard(f.name, setNames)) return null;
    return { card: `${t.card.set}-${t.card.number}`, stamp: [], plain: true };
  }
  if (/alternate art/i.test(`${groupName} ${f.name}`)) return { reason: 'alternate art: a card of its own, not a print' };
  if (st.unknown) return { reason: `"${st.unknown}" is no TCGdex stamp we know` };
  if (line?.player && words && !st.stamps.every(s => words.has(s))) return { reason: 'a player TCGdex has no word for' };
  if (st.stamps.length && st.stamps.every(s => ONLY_WHO.has(s)))
    return { reason: `${st.stamps.join(' and ')} alone: the event it is for is not in the name` };
  t ??= trace();
  if (!t.card) return original ? t : { reason: t.reason };
  const { stamps, ...print } = st;
  return { card: `${t.card.set}-${t.card.number}`, stamp: stamps, ...print, ...(!original && { promo: true }) };
}

/** A TCGdex print's kind, as print-overrides-model compares them. */
const tcgdexKind = v =>
  printKind({
    subtype: v?.subtype || undefined,
    foil: v?.foil || undefined,
    size: v?.size && v.size !== 'standard' ? v.size : undefined,
    stamp: v?.stamp || undefined,
  });

// Stamps a card has whatever else TCGplayer sells of it: no sign that TCGdex spells a
// product another way. World Championship players are the ones a deck line sells.
const EVERYDAY = v => !v?.stamp?.length || v.stamp.some(s => s === 'player-rewards-program' || s === '1st-edition');

/**
 * Print rows for the stamped and foil prints TCGdex lacks; the ones it lists (`covered`);
 * and the rest with a reason, for a person.
 * @param {{name:string, products:object[]}[]} groups  TCGplayer groups with their products
 * @param {Map} index  jumbo.mjs catalogueIndex()
 * @param {Map<number, string[]>} opts.printings  product id → TCGplayer printings
 * @param {Map<string, {flags:object, prints:object[]}>} opts.tcgdex  card id → TCGdex's
 *   flags and variants_detailed
 * @param {Set<string>} opts.words  the stamps TCGdex uses (stampedPrintOf)
 * @param {Map<string, string>} opts.was  `${card}|${kind}` → the type a row of that print
 *   has now. It is part of a collector's saved tick (ui/prints-model.js printKey), so a
 *   row keeps it although TCGplayer's printings change.
 * @returns {{rows:object[], covered:string[], left:{group:string, number:string, name:string, reason:string}[],
 *   conflicts:object[], lines:Map<string, {listed:number, added:number, left:number}>}}
 *   `conflicts`: entries for tools/lib/conflicts.mjs; `lines`: per product line, its
 *   products by outcome (products no rule reads are not counted)
 */
export function stampedPrintRows(
  groups,
  index,
  {
    counts = {},
    setNames = new Set(),
    promoSets = new Set(),
    words = null,
    printings = new Map(),
    tcgdex = new Map(),
    was = new Map(),
    issue,
  } = {},
) {
  const found = [];
  for (const g of groups || []) {
    for (const p of g.products || []) {
      const s = stampedPrintOf(p, g.name, index, { counts, setNames, promoSets, words });
      if (s) found.push({ group: g.name, facts: productFacts(p), ...s });
    }
  }
  found.sort(
    (a, b) => naturalCompare(a.facts.number, b.facts.number) || (a.facts.name < b.facts.name ? -1 : a.facts.name > b.facts.name ? 1 : 0),
  );
  const rows = [],
    left = [],
    conflicts = [],
    covered = new Set(),
    done = new Set(),
    lines = new Map();
  const count = (x, what) => {
    if (!productLine(x.group)) return;
    if (!lines.has(x.group)) lines.set(x.group, { listed: 0, added: 0, left: 0 });
    lines.get(x.group)[what]++;
  };
  const leave = (x, reason) => {
    left.push({ group: x.group, number: x.facts.number, name: x.facts.name, reason });
    count(x, 'left');
  };

  // What TCGplayer sells of each card: a stamp sold both with a foil and without is two
  // prints, and one TCGdex lists is explained by the product that names it.
  const sold = new Map();
  const stampKinds = stamp => {
    // TCGdex's own spellings of the same print: `set-logo` for "Prerelease", and a
    // prerelease staff print as `staff` alone next to its `set-logo` print.
    const kinds = new Set([printKind({ stamp }), printKind({ stamp: stamp.map(s => SAME_STAMP[s] || s) })]);
    const bare = stamp.filter(s => !SAME_STAMP[s]);
    if (bare.length && bare.length < stamp.length) kinds.add(printKind({ stamp: bare }));
    return kinds;
  };
  for (const x of found) {
    if (!x.card || !x.stamp.length) continue;
    if (!sold.has(x.card)) sold.set(x.card, { kinds: new Set(), foils: new Map() });
    const c = sold.get(x.card),
      k = printKind({ stamp: x.stamp });
    for (const kind of stampKinds(x.stamp)) c.kinds.add(kind);
    c.foils.set(k, new Set([...(c.foils.get(k) || []), x.foil || '']));
  }

  for (const x of found) {
    if (!x.card) {
      leave(x, x.reason);
      if (x.near) conflicts.push(nameConflict(x.near, cleanName(x.facts.name)));
      continue;
    }
    if (x.own) {
      count(x, 'listed');
      continue;
    }
    const td = tcgdex.get(x.card);
    if (!td) {
      leave(x, `TCGdex did not answer for ${x.card}`);
      continue;
    }
    const sells = printings.get(x.facts.id) || [];
    const source = priceGuide(x.group);
    if (x.plain) {
      if (sells.join() !== 'Normal') {
        leave(x, 'a theme deck card with a holo finish TCGplayer does not name');
        continue;
      }
      const key = `${x.card}|normal`;
      if (td.flags?.normal || !td.flags?.holo) {
        count(x, 'listed');
        if (td.flags?.normal) covered.add(key);
        continue;
      }
      count(x, 'added');
      if (!done.has(key)) rows.push({ lang: 'en', card: x.card, type: 'normal', source, issue });
      done.add(key);
      continue;
    }
    const prints = td.prints || [];
    const kind = printKind(x);
    const key = `${x.card}|${kind}`;
    const kinds = x.stamp.length ? stampKinds(x.stamp) : new Set();
    // A product name seldom says the foil ("Cosmos"), so a TCGdex print with one is the
    // same, unless TCGplayer sells the stamp both ways.
    const split = sold.get(x.card)?.foils.get(printKind({ stamp: x.stamp }))?.size > 1;
    const stampOnly = v => printKind({ stamp: v?.stamp || undefined });
    const size = v => (v?.size && v.size !== 'standard' ? v.size : '');
    const same = v =>
      x.size
        ? // A First Partner Jumbo card, whichever name TCGdex gives its logo.
          size(v) === x.size && !!v?.stamp?.length
        : x.stamp.length
          ? !size(v) && kinds.has(stampOnly(v)) && (!split || (v?.foil || '') === (x.foil || ''))
          : tcgdexKind(v) === kind;
    if (prints.some(same)) {
      covered.add(key);
      count(x, 'listed');
      continue;
    }
    // The same foil with a stamp TCGplayer's name does not mention.
    if (!x.stamp.length && prints.some(v => v?.foil === x.foil && !size(v) && !EVERYDAY(v) && !sold.get(x.card)?.kinds.has(stampOnly(v)))) {
      leave(x, `TCGdex lists this foil of ${x.card} with a stamp`);
      continue;
    }
    // TCGdex and TCGplayer do not always agree on a Worlds card's year: where TCGdex lists
    // stamped prints of the card, it spells them its own way, and we add none. The same for
    // a note only a line's rule reads, when no product explains a print TCGdex lists.
    const other = x.stamp.some(s => WORLDS.test(s))
      ? prints.filter(v => v?.stamp?.length)
      : x.viaLine
        ? prints.filter(
            v => !size(v) && ((x.foil && LEAGUE_FOILS.has(v?.foil)) || !EVERYDAY(v)) && !sold.get(x.card)?.kinds.has(stampOnly(v)),
          )
        : [];
    if (other.length) {
      const at = x.card.lastIndexOf('-');
      conflicts.push({
        lang: 'en',
        set: x.card.slice(0, at),
        number: x.card.slice(at + 1),
        what: 'stamp',
        ours: other.map(v => [v.foil, ...(v.stamp || [])].filter(Boolean).join('+')),
        theirs: [x.foil, ...x.stamp].filter(Boolean).join('+'),
      });
      leave(x, `TCGdex lists other stamped prints of ${x.card}`);
      continue;
    }
    count(x, 'added');
    if (done.has(key)) continue; // a second product of one print (another printing)
    done.add(key);
    // A Prize Pack product with both printings: the holo one is the Cosmos print's.
    const plainToo = productLine(x.group)?.closed && !x.foil && sells.includes('Normal') && sells.includes('Holofoil');
    const type =
      was.get(key) || x.type || (plainToo ? 'normal' : printingType(sells)) || (x.foil ? 'holo' : flagType(td.flags)) || 'normal';
    rows.push({
      lang: 'en',
      card: x.card,
      type,
      ...(x.foil && { foil: x.foil }),
      ...(x.size && { size: x.size }),
      ...(x.stamp.length && { stamp: x.stamp }),
      source,
      issue,
    });
  }
  return { rows, covered: [...covered].sort(), left, conflicts, lines };
}
