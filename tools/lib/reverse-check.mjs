// =============================================================================
// tools/lib/reverse-check.mjs — the BW/XY/SM reverse-holo rule (js/api/variants.js,
// REVERSE_GAP) against TCGplayer's printings, card by card. Pure: no fs, no fetch;
// tools/reverse-check.mjs reads the files and makes the requests.
//
//   confirmed   the rule gives a reverse and TCGplayer lists one → data/reverse-check.json
//   absent      the rule gives one, TCGplayer has the card's printings and no reverse
//   extra       TCGplayer lists a reverse the rule does not give and TCGdex does not list
//   unchecked   TCGplayer has no such card, or no printings for it: stays inferred
//   agreed      how many cards neither side gives a reverse (EX, GX, Prism Star…)
// `absent` and `extra` become rows of data/print-overrides.json.
// =============================================================================

import { REVERSE_GAP, normalizeVariants } from '../../js/api/variants.js';
import { numberKey } from '../../js/api/overrides-model.js';
import { naturalCompare } from '../../js/api/catalog-model.js';
import { groupCards, head, looseCard, matchGroups, numberOf } from './tcgcsv.mjs';
import { priceGuide } from './stamped.mjs';

const REVERSE = 'Reverse Holofoil';
// "Eevee (83)", "Psychic Energy (#8)": a number, not another print.
const PLAIN_NOTE = /^#?\d+(?:\/\d+)?$/;
const SPECIAL_NOTE = /holo|foil|\bice\b|prerelease|staff|stamp|promo|league|championship|worlds|jumbo|exclusive|deck/i;
const notes = name => [...String(name || '').matchAll(/\(([^)]*)\)|\[([^\]]*)\]/g)].map(m => (m[1] ?? m[2]).trim());
// "Nidoran♀" and "Nidoran F", "Unit Energy GrassFireWater" and "Unit Energy GRW".
const firstWord = name =>
  /[a-z0-9]+/.exec(
    String(name || '')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase(),
  )?.[0];

/**
 * The products that are the card itself, of those with its set and number: the ones with
 * its name and no note; else, where TCGplayer words the card another way ("Sceptile
 * (Omega)", "N (Supporter)"), those that begin with the same word and whose note does not
 * name a special print ("Cosmos Holo", "Prerelease").
 */
function productsOf(all, name) {
  const plain = all.filter(p => looseCard(p.name) === looseCard(name) && notes(p.name).every(n => PLAIN_NOTE.test(n)));
  return plain.length ? plain : all.filter(p => firstWord(p.name) === firstWord(name) && !notes(p.name).some(n => SPECIAL_NOTE.test(n)));
}

const inScope = id => REVERSE_GAP.has(id);
const byCard = (a, b) => naturalCompare(a.set, b.set) || naturalCompare(a.number, b.number);

/** The TCGplayer groups that are the rule's sets: set id → group. */
export function reverseGroups(groups, ours) {
  const sized = groups.map(g => ({ ...g, cards: groupCards(g.products, 'en').theirs.size })).filter(g => g.cards);
  const out = new Map();
  for (const [g, m] of matchGroups(sized, ours)) if (m.id && inScope(m.id) && !out.has(m.id)) out.set(m.id, g);
  return out;
}

/**
 * @param {object[]} cards  TCGdex's English cards (print-sources.mjs)
 * @param {Map<string, {name:string, products:object[]}>} bySet  reverseGroups()
 * @param {Map<number, string[]>} printings  product id → TCGplayer printings
 * @returns {{confirmed, absent, extra, unchecked, agreed, conflicts}}  the first four as
 *   { set, number, group?, reason? }, in card order
 */
export function checkReverses(cards, bySet, printings) {
  const products = new Map(); // `${set}|${numberKey}` → products
  for (const [set, g] of bySet) {
    for (const p of g.products) {
      const num = numberOf(p);
      if (!num) continue;
      const k = `${set}|${numberKey('en', head(num))}`;
      products.set(k, [...(products.get(k) || []), p]);
    }
  }
  const out = { confirmed: [], absent: [], extra: [], unchecked: [], agreed: 0, conflicts: [] };
  for (const d of cards) {
    const set = d.set?.id;
    if (!inScope(set)) continue;
    const v = normalizeVariants(d);
    if (!v) continue;
    const inferred = !!v.inferred?.includes('reverse');
    if (v.reverse && !inferred) continue; // TCGdex lists it itself
    const number = String(d.localId);
    const at = { set, number };
    const all = products.get(`${set}|${numberKey('en', number)}`) || [];
    const mine = productsOf(all, d.name);
    const kinds = new Set(mine.flatMap(p => printings.get(p.productId) || []));
    if (!kinds.size) {
      if (all.length && !all.some(p => firstWord(p.name) === firstWord(d.name))) {
        out.conflicts.push({ lang: 'en', ...at, what: 'name', ours: d.name, theirs: all[0].name });
      }
      if (inferred)
        out.unchecked.push({ ...at, reason: !all.length ? 'no product' : !mine.length ? 'only as another card or print' : 'no printings' });
      continue;
    }
    const group = bySet.get(set).name;
    if (inferred) out[kinds.has(REVERSE) ? 'confirmed' : 'absent'].push({ ...at, group });
    else if (kinds.has(REVERSE)) out.extra.push({ ...at, group });
    else out.agreed++;
  }
  for (const k of ['confirmed', 'absent', 'extra', 'unchecked']) out[k].sort(byCard);
  return out;
}

/** The print-override rows of a check, under the import's issue. */
export function reverseRows({ absent, extra }, issue) {
  const row = c => ({ lang: 'en', card: `${c.set}-${c.number}`, type: 'reverse', source: priceGuide(c.group), issue });
  return [...absent.map(c => ({ ...row(c), absent: true })), ...extra.map(row)];
}

/** data/reverse-check.json's text: set → confirmed numbers, one set per line. */
export function formatConfirmed(confirmed) {
  const bySet = new Map();
  for (const c of confirmed) bySet.set(c.set, [...(bySet.get(c.set) || []), c.number]);
  const lines = [...bySet]
    .sort(([a], [b]) => naturalCompare(a, b))
    .map(([set, numbers]) => `${JSON.stringify(set)}: ${JSON.stringify([...numbers].sort(naturalCompare))}`);
  return `{\n  "schemaVersion": 1,\n  "source": "tcgplayer",\n  "confirmed": {${lines.length ? `\n    ${lines.join(',\n    ')}\n  ` : ''}}\n}\n`;
}
