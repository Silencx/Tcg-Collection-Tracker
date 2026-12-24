// =============================================================================
// api/print-overrides-model.js — prints no source lists, added by hand
// (data/print-overrides.json). The print counterpart of overrides-model.js: there a card
// is missing, here a print of a card TCGdex does list. Today those are Jumbo cards
// (tools/jumbo-prints.mjs) and stamped, foil and theme deck prints (tools/stamped-prints.mjs).
//
// A row is { lang, card, type, foil?, size?, stamp?, absent?, source, issue }:
//   lang    the language whose card it is: a LANGUAGES code ('en', 'de', …)
//   card    the card's TCGdex id ('xyp-XY17')
//   type    the print's type, as TCGdex's variants_detailed has it ('holo', 'normal', …)
//   foil    the foil's pattern, as TCGdex spells it ('cosmos')
//   size    'jumbo' for an oversized print
//   stamp   stamps on the print, as TCGdex spells them (['pre-release'])
//   absent  true: a print a rule inferred does not exist (a plain print, so no foil/size/stamp)
//   source  the proof link
//   issue   the GitHub issue the row belongs to; one issue may hold a whole import
//
// A row's print joins its card's `variants` (api/variants.js shape) after the card's own
// prints, unless the card already has a print of that kind (any Jumbo print, for a Jumbo
// row). So once TCGdex lists a card's Jumbo print, the row steps aside on its own.
// An `absent` row instead takes away the print of its type that api/variants.js inferred
// (`variants.inferred`); a print TCGdex lists itself is never removed.
//
// data/reverse-check.json is the other half of that check: the inferred reverse holos
// TCGplayer lists as well (tools/reverse-check.mjs). They stop being inferred.
// Pure: no fetch, no DOM. js/api/print-overrides.js loads the files; the tools read them too.
// =============================================================================

import { LANGUAGES } from '../config.js';

/** Print types TCGdex uses (its VariantType). */
export const PRINT_TYPES = Object.freeze(['normal', 'holo', 'reverse', 'lenticular', 'metal']);
const SIZES = new Set(['jumbo']);
const LANGS = new Set(LANGUAGES.map(l => l.code));
// A TCGdex card id: set id, '-', local id ('swsh12.5-160', 'tk-ex-p-1'). The local id is
// what follows the last '-', as everywhere in the app.
export const CARD_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}-[A-Za-z0-9]{1,16}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * The valid rows of a print-overrides file, in file order. No file, a malformed file or
 * a malformed row reads as no override: the app never depends on this file.
 */
export function readPrintOverrides(json) {
  const list = Array.isArray(json?.prints) ? json.prints : [];
  const out = [];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    if (!LANGS.has(r.lang)) continue;
    if (typeof r.card !== 'string' || !CARD_RE.test(r.card)) continue;
    if (!PRINT_TYPES.includes(r.type)) continue;
    if (r.size !== undefined && !SIZES.has(r.size)) continue;
    if (r.foil !== undefined && !(typeof r.foil === 'string' && SLUG_RE.test(r.foil))) continue;
    if (
      r.stamp !== undefined &&
      !(Array.isArray(r.stamp) && r.stamp.length && r.stamp.every(s => typeof s === 'string' && SLUG_RE.test(s)))
    )
      continue;
    if (r.absent !== undefined && !(r.absent === true && r.foil === undefined && r.size === undefined && r.stamp === undefined)) continue;
    if (!Number.isInteger(r.issue) || r.issue < 1) continue;
    const row = { lang: r.lang, card: r.card, type: r.type };
    if (r.foil) row.foil = r.foil;
    if (r.size) row.size = r.size;
    if (r.stamp) row.stamp = [...r.stamp];
    if (r.absent) row.absent = true;
    row.source = typeof r.source === 'string' ? r.source : '';
    row.issue = r.issue;
    out.push(row);
  }
  return out;
}

/** A row's print, in api/variants.js's compact shape ({type, foil?, size?, stamp?}). */
export function rowPrint(r) {
  const p = { type: r.type };
  if (r.foil) p.foil = r.foil;
  if (r.size) p.size = r.size;
  if (r.stamp?.length) p.stamp = [...r.stamp];
  return p;
}

/**
 * What makes a print special beyond its type: 'jumbo', 'pre-release', 'shadowless.1st-edition'.
 * '' for a plain print. Two prints of one kind are one print, whatever their type, so a
 * Jumbo row steps aside for ANY Jumbo print the card has.
 */
export function printKind(p) {
  return [p.subtype, p.foil, p.size, ...[...(p.stamp || [])].sort()].filter(Boolean).join('.');
}
const sameKind = (a, b) => {
  const k = printKind(b);
  return k ? printKind(a) === k : !printKind(a) && a.type === b.type;
};

// The plain prints the five flags stand for (as ui/prints-model.js printsOf reads them).
const FLAG_TYPES = ['normal', 'holo', 'reverse'];

/**
 * `variants` with `extra` prints added after the card's own, each unless the card has a
 * print of its kind already. The card's own list is written out first, flags included
 * (exactly what printsOf would show), so a Holo Jumbo print never hides the plain holo.
 * Returns `v` itself when nothing is added, and never changes it.
 */
export function addPrints(v, extra) {
  if (!v || typeof v !== 'object' || !extra?.length) return v;
  const own = Array.isArray(v.prints) ? v.prints.filter(p => p && typeof p.type === 'string') : [];
  for (const type of FLAG_TYPES) if (v[type] && !own.some(p => p.type === type)) own.push({ type });
  const add = [];
  for (const p of extra) if (![...own, ...add].some(h => sameKind(h, p))) add.push(p);
  return add.length ? { ...v, prints: [...own, ...add] } : v;
}

/**
 * `variants` without the inferred prints `gone` names: the type's flag goes off and it
 * leaves `inferred`. A type TCGdex lists a plain print of stays. Returns `v` itself when
 * nothing is removed, and never changes it.
 */
export function dropPrints(v, gone) {
  if (!v?.inferred?.length || !gone?.length) return v;
  const own = Array.isArray(v.prints) ? v.prints : [];
  const drop = v.inferred.filter(type => gone.some(p => p.type === type) && !own.some(p => p?.type === type && !printKind(p)));
  if (!drop.length) return v;
  const out = { ...v };
  for (const type of drop) out[type] = false;
  const left = v.inferred.filter(type => !drop.includes(type));
  if (left.length) out.inferred = left;
  else delete out.inferred;
  return out;
}

/**
 * The cards with the language's print overrides applied to their `variants`:
 * `absent` rows take their inferred prints away, the others add theirs. A card with no
 * variant data keeps none: a print list made of overrides alone would hide the card's own
 * prints. Changed cards are copies; the rest are the same objects.
 */
export function withPrintOverrides(cards, rows, lang = 'en') {
  const byCard = new Map();
  for (const r of rows || []) {
    if (r.lang !== lang) continue;
    if (!byCard.has(r.card)) byCard.set(r.card, { add: [], gone: [] });
    byCard.get(r.card)[r.absent ? 'gone' : 'add'].push(rowPrint(r));
  }
  if (!byCard.size || !Array.isArray(cards)) return cards;
  let changed = false;
  const out = cards.map(c => {
    const mine = c && byCard.get(c.id);
    if (!mine || !c.variants) return c;
    const v = addPrints(dropPrints(c.variants, mine.gone), mine.add);
    if (v === c.variants) return c;
    changed = true;
    return { ...c, variants: v };
  });
  return changed ? out : cards;
}

/** data/reverse-check.json → the ids of the cards whose reverse holo is confirmed. */
export function readConfirmed(json) {
  const out = new Set();
  const sets = json?.confirmed;
  if (!sets || typeof sets !== 'object') return out;
  for (const [set, numbers] of Object.entries(sets)) {
    if (Array.isArray(numbers)) for (const n of numbers) if (typeof n === 'string') out.add(`${set}-${n}`);
  }
  return out;
}

/** Does any card carry a reverse holo that is only inferred? */
export const hasInferred = cards => !!cards?.some(c => c?.variants?.inferred?.includes('reverse'));

/**
 * The cards with their confirmed reverse holos no longer marked `inferred`. Changed cards
 * are copies; the rest are the same objects.
 */
export function withConfirmed(cards, confirmed) {
  if (!confirmed?.size || !hasInferred(cards)) return cards;
  return cards.map(c => {
    if (!c?.variants?.inferred?.includes('reverse') || !confirmed.has(c.id)) return c;
    const { inferred, ...variants } = c.variants;
    const left = inferred.filter(t => t !== 'reverse');
    return { ...c, variants: left.length ? { ...variants, inferred: left } : variants };
  });
}
