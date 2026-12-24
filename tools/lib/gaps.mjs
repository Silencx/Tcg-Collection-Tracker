// =============================================================================
// tools/lib/gaps.mjs — the gap audit (tools/gap-report.mjs): what the committed snapshot
// lacks, measured before any new source is added, and ranked by how many cards or prints
// each gap costs a collector.
//
// Pure: the tool reads the files and hands them in. Four questions:
//   counts   each set's card list against its printed size and its full size (secret
//            rares included), per language; English also against pokemon-tcg-data's
//            printedTotal/total and its card list, when its answers are cached
//   cards    cards with no scan, and English cards with no or only inferred print data
//   prints   special prints TCGplayer sells as products of their own (Poké Ball and
//            Master Ball patterns, Cosmos Holo…) that TCGdex does not list
//   sets     sets with no card list at all, and TCGplayer product lines TCGdex has no
//            set for
// Prices are not measured: the snapshot has none by design (see the report).
// =============================================================================

import { tcgdexEntries, jpEntries, findGaps } from './coverage.mjs';
import { looseCard, numberOf, head } from './tcgcsv.mjs';
import { numberKey } from '../../js/api/overrides-model.js';
import { rowHasScan, naturalCompare } from '../../js/api/catalog-model.js';
import { normalizeVariants } from '../../js/api/variants.js';
import { jpCardRows, jpImageKeyFor } from '../../js/api/jp-model.js';

const byNumber = (a, b) => naturalCompare(a, b);

// ── Our side ──────────────────────────────────────────────────────────────────

/**
 * A language's catalogue rows → set id → Map numberKey → { number, name, scan }. A card
 * is filed in more than one shard when its Pokédex numbers name several Pokémon, so the
 * rows repeat; one entry per card.
 * @param {Array[]} rows  [set, number, name, category, dexIds?, 0?] from data/cat/{lang}/
 */
export function catalogueSets(rows, lang = 'en') {
  const out = new Map();
  for (const r of rows || []) {
    if (!Array.isArray(r) || typeof r[0] !== 'string' || r[1] == null) continue;
    if (!out.has(r[0])) out.set(r[0], new Map());
    const k = numberKey(lang, r[1]);
    if (!out.get(r[0]).has(k)) out.get(r[0]).set(k, { number: String(r[1]), name: String(r[2] ?? ''), scan: rowHasScan(r) });
  }
  return out;
}

/**
 * The card numbers coverage.mjs compares, per language and set: the catalogue's, plus
 * the hand-added cards of data/overrides.json (the app shows those too). A set the
 * language names but the catalogue holds no card of gets [], so it reads as "no card
 * list"; a language with no catalogue at all gets nothing, so its sets read as unchecked.
 * @param {object} names  data/sets.json `names`: { lang: { setId: name } }
 * @param {Map<string, Map>} catalogues  lang → catalogueSets()
 * @param {Array<{lang,set,number}>} overrides
 */
export function numbersByLang(names, catalogues, overrides = []) {
  const out = {};
  for (const [lang, sets] of Object.entries(names || {})) {
    const cat = catalogues.get(lang);
    if (!cat) continue;
    out[lang] = {};
    for (const id of Object.keys(sets || {})) out[lang][id] = [...(cat.get(id)?.values() || [])].map(c => c.number);
  }
  for (const o of overrides) {
    const list = out[o.lang]?.[o.set];
    if (list && !list.some(n => numberKey(o.lang, n) === numberKey(o.lang, o.number))) list.push(o.number);
  }
  return out;
}

/**
 * Every set of every language compared with its count (coverage.mjs), Japanese included.
 * @returns {{entries: object[], result: ReturnType<typeof findGaps>}}
 */
export function setCounts(sets, numbers, { jpSets = null, jpRows = [], overrides = [], skip = () => false, copied = {} } = {}) {
  const entries = tcgdexEntries(sets, numbers, { skip });
  if (jpSets) {
    const extra = overrides.filter(o => o.lang === 'ja').map(o => [o.set, o.number, o.name, null, numberKey('ja', o.number)]);
    entries.push(...jpEntries(jpSets, [...jpRows, ...extra]));
  }
  return { entries, result: findGaps(entries, { copied }) };
}

// Sets TCGdex names but files its cards elsewhere, so an empty list there is no gap.
export const FILED_ELSEWHERE = Object.freeze({
  jumbo: 'TCGdex files a Jumbo card as a print of the normal card (print overrides add the rest)',
  rc: 'TCGdex numbers the Radiant Collection RC1… in its main sets (bw11, g1)',
});

/**
 * One line per language: how many sets it names, how many of them have a card list, and
 * how many cards are missing from the sets that have one and from the sets that do not.
 * A set with no count is left out of the card sums (and counted as unchecked); an empty
 * set in `filedElsewhere` is counted as `elsewhere`, and one shown from another language's
 * list as `copied`, not as a set with no list.
 */
export function languageSummary({ entries, result }, { filedElsewhere = FILED_ELSEWHERE } = {}) {
  const gapOf = new Map(result.gaps.map(g => [`${g.lang}|${g.set}`, g]));
  const copies = new Set((result.copied || []).map(c => `${c.lang}|${c.set}`));
  const out = new Map();
  for (const e of entries) {
    if (!out.has(e.lang))
      out.set(e.lang, {
        lang: e.lang,
        sets: 0,
        withList: 0,
        noList: 0,
        noListCards: 0,
        elsewhere: 0,
        copied: 0,
        listed: 0,
        holes: 0,
        short: 0,
        holeSets: 0,
        unchecked: 0,
      });
    const s = out.get(e.lang);
    s.sets++;
    const listed = Array.isArray(e.numbers) ? new Set(e.numbers.map(n => numberKey(e.lang, n))).size : 0;
    s.listed += listed;
    if (copies.has(`${e.lang}|${e.set}`)) {
      s.copied++;
      continue;
    }
    if (!Array.isArray(e.numbers) || !e.count?.official) {
      s.unchecked++;
      if (listed) s.withList++;
      continue;
    }
    if (!listed && filedElsewhere[e.set]) {
      s.elsewhere++;
      continue;
    }
    if (!listed) {
      s.noList++;
      s.noListCards += Math.max(e.count.official, e.count.total || 0);
      continue;
    }
    s.withList++;
    const g = gapOf.get(`${e.lang}|${e.set}`);
    if (g && (g.missing || g.short)) {
      s.holeSets++;
      s.holes += g.missing;
      s.short += g.short;
    }
  }
  return [...out.values()];
}

// ── A second count: pokemon-tcg-data ──────────────────────────────────────────

const day = d =>
  String(d || '')
    .replace(/\//g, '-')
    .slice(0, 10);

/**
 * pokemon-tcg-data's sets → our set ids, the way tools/ptcg-data-probe.mjs matches them:
 * same id and name, else one set of ours with that name, else one with that date (within
 * the sets that name could mean). Several of theirs may land on one of ours (Hidden Fates
 * and its Shiny Vault are one TCGdex set).
 * @param {Array<{id,name,releaseDate}>} theirs  sets/en.json
 * @param {{names:{en:object}, dates?:object, setSeries?:object}} sets  data/sets.json
 * @param {(s:string)=>string} loose  tools/lib/tcgcsv.mjs's set-name folding
 * @returns {Map<string, string|null>} their set id → our set id
 */
export function matchPtcgSets(theirs, sets, loose) {
  const names = sets?.names?.en || {};
  const byName = new Map(),
    byDate = new Map();
  for (const [id, name] of Object.entries(names)) {
    if (sets.setSeries?.[id] === 'tcgp') continue;
    const k = loose(name);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(id);
    const d = sets.dates?.[id];
    if (d) {
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d).push(id);
    }
  }
  const out = new Map();
  for (const s of theirs || []) {
    let id;
    if (names[s.id] && loose(names[s.id]) === loose(s.name)) id = s.id;
    else {
      const n = byName.get(loose(s.name)) || [];
      const d = (byDate.get(day(s.releaseDate)) || []).filter(x => !n.length || n.includes(x));
      id = n.length === 1 ? n[0] : d.length === 1 ? d[0] : names[s.id] ? s.id : null;
    }
    out.set(s.id, id);
  }
  return out;
}

/**
 * Our set id → what pokemon-tcg-data says about it: printedTotal and total (summed when
 * several of its sets are one of ours), the numbers it lists, and those it has an image for.
 * @param {Array<{id,printedTotal,total}>} theirSets
 * @param {Map<string, Array<{number:string, images?:object}>>} theirCards  their set id → cards
 * @param {Map<string, string|null>} match  matchPtcgSets()
 */
export function ptcgBySet(theirSets, theirCards, match) {
  const out = new Map();
  for (const s of theirSets || []) {
    const id = match.get(s.id);
    if (!id) continue;
    if (!out.has(id)) out.set(id, { printed: 0, total: 0, numbers: new Set(), imaged: new Set() });
    const o = out.get(id);
    o.printed += Number(s.printedTotal) || 0;
    o.total += Number(s.total) || 0;
    for (const c of theirCards.get(s.id) || []) {
      if (c?.number == null) continue;
      o.numbers.add(numberKey('en', c.number));
      if (c.images?.small || c.images?.large) o.imaged.add(numberKey('en', c.number));
    }
  }
  return out;
}

/** How many of our English cards with no scan (as scanGaps) pokemon-tcg-data has an image for. */
export function ptcgImagesFor(catalogue, ptcg, hosted = () => false) {
  let n = 0;
  for (const [set, numbers] of catalogue) {
    const imaged = ptcg?.get(set)?.imaged;
    if (!imaged) continue;
    for (const [k, c] of numbers) if (!c.scan && !hosted(set, c.number) && imaged.has(k)) n++;
  }
  return n;
}

/**
 * The English per-set table: TCGdex's list against its printed size and the full size,
 * with pokemon-tcg-data's sizes and the numbers only it, or only TCGplayer, lists.
 * @param {object[]} entries  setCounts().entries, English ones are used
 * @param {Map} gapsBySet  set id → coverage gap (findGaps)
 * @param {Map} ours  catalogueSets('en')
 * @param {Map} [ptcg]  ptcgBySet()
 * @param {Map<string,string[]>} [tcgplayerOnly]  set id → numbers only TCGplayer lists
 */
export function englishSetRows(entries, gapsBySet, ours, { ptcg = new Map(), tcgplayerOnly = new Map() } = {}) {
  const rows = [];
  for (const e of entries) {
    if (e.lang !== 'en') continue;
    const mine = ours.get(e.set) || new Map();
    const g = gapsBySet.get(e.set);
    const p = ptcg.get(e.set);
    const ptcgOnly = p ? [...p.numbers].filter(k => !mine.has(k)).sort(byNumber) : [];
    // Which of the holes in TCGdex's run the second source fills.
    const holes = g?.missingNumbers || [];
    const filled = p ? holes.filter(n => p.numbers.has(String(n))).length : 0;
    rows.push({
      set: e.set,
      name: e.name,
      listed: mine.size,
      printed: e.count?.official ?? null,
      total: e.count?.total ?? null,
      missing: g?.missing ?? 0,
      missingNumbers: holes,
      short: g?.short ?? 0,
      ptcgPrinted: p?.printed ?? null,
      ptcgTotal: p?.total ?? null,
      ptcgOnly,
      holesFilledByPtcg: filled,
      tcgplayerOnly: tcgplayerOnly.get(e.set) || [],
    });
  }
  return rows;
}

// ── Images ────────────────────────────────────────────────────────────────────

/**
 * Per set: cards, and cards with a scan neither at TCGdex nor hosted here. Most missing first.
 * @param {(set:string, number:string) => boolean} [hosted]
 */
export function scanGaps(catalogue, hosted = () => false) {
  const sets = [];
  let cards = 0,
    noScan = 0;
  for (const [set, numbers] of catalogue) {
    const n = numbers.size,
      without = [...numbers.values()].filter(c => !c.scan && !hosted(set, c.number)).length;
    cards += n;
    noScan += without;
    if (without) sets.push({ set, cards: n, noScan: without });
  }
  sets.sort((a, b) => b.noScan - a.noScan || (a.set < b.set ? -1 : 1));
  return { cards, noScan, sets };
}

/**
 * Japanese cards by where their picture comes from: a scan hosted here (data/img-index.json),
 * a Limitless address (the set has a Limitless code; the scan itself is not checked), or none.
 * Only the cards the app shows (jp-model.jpCardRows), not their separately-listed prints.
 * @param {Array<{key,limitless}>} jpSets
 * @param {Array[]} jpRows  [setKey, number, name, print, numKey]
 * @param {Set<string>} hosted  img-index keys ("jp/{setKey}/{numKey}") that have a file
 */
export function jpImageGaps(jpSets, jpRows, hosted) {
  const limitless = new Set((jpSets || []).filter(s => s.limitless).map(s => s.key));
  const seen = new Set(),
    bySet = new Map();
  let cards = 0,
    local = 0,
    viaLimitless = 0,
    none = 0;
  for (const r of jpCardRows(jpRows)) {
    const key = jpImageKeyFor(r[0], r[4]);
    if (seen.has(key)) continue;
    seen.add(key);
    cards++;
    if (hosted.has(key)) local++;
    else if (limitless.has(r[0])) viaLimitless++;
    else {
      none++;
      bySet.set(r[0], (bySet.get(r[0]) || 0) + 1);
    }
  }
  const sets = [...bySet].map(([set, n]) => ({ set, noScan: n })).sort((a, b) => b.noScan - a.noScan || (a.set < b.set ? -1 : 1));
  return { cards, local, viaLimitless, none, sets };
}

// ── Prints ────────────────────────────────────────────────────────────────────

/**
 * English print data, card by card: what TCGdex's GraphQL gives each catalogue card once
 * api/variants.js has read it.
 *   none       TCGdex sets no flag (whatever the BW/XY/SM rule would add)
 *   inferred   the reverse holo comes from the BW/XY/SM rarity rule, not from TCGdex, and
 *              is not among the `confirmed` card ids (data/reverse-check.json)
 *   unread     the card is in the catalogue but not in the GraphQL answer
 * @param {Map} catalogue  catalogueSets('en')
 * @param {Map<string, object>} gqlById  card id → GraphQL card
 */
export function printGaps(catalogue, gqlById, { confirmed = new Set() } = {}) {
  const out = { cards: 0, special: 0, none: [], unread: [], inferred: new Map() };
  for (const [set, numbers] of catalogue) {
    for (const c of numbers.values()) {
      const id = `${set}-${c.number}`;
      out.cards++;
      const d = gqlById.get(id);
      if (!d) {
        out.unread.push(id);
        continue;
      }
      const f = d.variants || {};
      if (!(f.normal || f.reverse || f.holo || f.firstEdition || f.wPromo)) {
        out.none.push(id);
        continue;
      }
      const v = normalizeVariants(d);
      if (v.prints) out.special++;
      if (v.inferred?.includes('reverse') && !confirmed.has(id)) out.inferred.set(set, (out.inferred.get(set) || 0) + 1);
    }
  }
  return out;
}

// TCGplayer's word for a print, in a product name's last brackets ("Budew (Poke Ball
// Pattern)"), and how TCGdex marks that print in variants_detailed. Stamps are left to
// tools/stamped-prints.mjs, Jumbo cards to tools/jumbo-prints.mjs.
export const PRINT_KINDS = Object.freeze([
  { kind: 'pokeball', label: 'Poké Ball pattern', re: /\bpok[eé] ?ball\b/i, has: p => p.foil === 'pokeball' },
  { kind: 'masterball', label: 'Master Ball pattern', re: /\bmaster ?ball\b/i, has: p => p.foil === 'masterball' },
  { kind: 'duskball', label: 'Dusk Ball pattern', re: /\bdusk ?ball\b/i, has: p => p.foil === 'duskball' },
  { kind: 'loveball', label: 'Love Ball pattern', re: /\blove ?ball\b/i, has: p => p.foil === 'loveball' },
  { kind: 'friendball', label: 'Friend Ball pattern', re: /\bfriend ?ball\b/i, has: p => p.foil === 'friendball' },
  { kind: 'quickball', label: 'Quick Ball pattern', re: /\bquick ?ball\b/i, has: p => p.foil === 'quickball' },
  { kind: 'energy', label: 'Energy Symbol pattern', re: /\benergy symbol\b/i, has: p => p.foil === 'energy' },
  { kind: 'cosmos', label: 'Cosmos Holo', re: /\bcosmos\b/i, has: p => p.foil === 'cosmos' },
  { kind: 'cracked-ice', label: 'Cracked Ice Holo', re: /\bcracked ice\b/i, has: p => p.foil === 'cracked-ice' },
  { kind: 'reverse', label: 'Reverse Holo', re: /^reverse holo/i, has: p => p.type === 'reverse' },
]);

/** "Budew (Poke Ball Pattern)" → the PRINT_KINDS entry, or null for any other product. */
export function printKindOf(productName) {
  const m = String(productName || '').match(/\(([^()]*)\)\s*$/);
  return m ? PRINT_KINDS.find(k => k.re.test(m[1].trim())) || null : null;
}

/**
 * TCGplayer's special-print products against TCGdex's prints of the same card.
 * @param {Array<{products:object[]}>} groups  TCGplayer groups with their products
 * @param {(group)=>string|null} setOf  the set of ours a group lists (by name, date or cards)
 * @param {Map} ours  catalogueSets('en')
 * @param {Map<string, object>} gqlById  card id → GraphQL card (variants_detailed)
 * @returns {{bySet: Array<{set, kind, label, tcgplayer, tcgdex, missing:string[]}>, untraced: number}}
 */
export function patternPrintGaps(groups, setOf, ours, gqlById) {
  const acc = new Map();
  let untraced = 0;
  for (const g of groups || []) {
    const set = setOf(g);
    if (!set || !ours.has(set)) continue;
    for (const p of g.products || []) {
      const kind = printKindOf(p?.name);
      const num = kind && numberOf(p);
      if (!num) continue;
      const card = ours.get(set).get(numberKey('en', head(num)));
      if (!card || looseCard(card.name) !== looseCard(p.name)) {
        untraced++;
        continue;
      }
      const id = `${set}-${card.number}`;
      const k = `${set}|${kind.kind}`;
      if (!acc.has(k)) acc.set(k, { set, kind: kind.kind, label: kind.label, tcgplayer: 0, tcgdex: 0, missing: [] });
      const a = acc.get(k);
      a.tcgplayer++;
      if ((gqlById.get(id)?.variants_detailed || []).some(kind.has)) a.tcgdex++;
      else a.missing.push(id);
    }
  }
  const bySet = [...acc.values()].sort(
    (a, b) => b.missing.length - a.missing.length || (a.set < b.set ? -1 : a.set > b.set ? 1 : a.kind < b.kind ? -1 : 1),
  );
  return { bySet, untraced };
}

// ── Ranking ───────────────────────────────────────────────────────────────────

/**
 * Gaps, largest first. Each: { area, lang, what, count, unit, sets, fill }. Rows with a
 * count of 0 are dropped; ties keep the order given.
 */
export function rankGaps(items) {
  return (items || [])
    .filter(i => i && i.count > 0)
    .map((i, at) => ({ i, at }))
    .sort((a, b) => b.i.count - a.i.count || a.at - b.at)
    .map(x => x.i);
}

// ── Markdown ──────────────────────────────────────────────────────────────────

export const cell = s =>
  String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();
export const table = (head, rows) => [
  `| ${head.map(h => h.replace(/^[<>]/, '')).join(' | ')} |`,
  `|${head.map(h => (h.startsWith('>') ? '---:' : '---')).join('|')}|`,
  ...rows.map(r => `| ${r.map(cell).join(' | ')} |`),
];

/** [1,2,3,7] → "1-3, 7"; a long list is cut after `max` ranges. */
export function ranges(nums, max = 12) {
  const parts = [];
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`);
    i = j;
  }
  return parts.length > max ? `${parts.slice(0, max).join(', ')}, … (${parts.length - max} more)` : parts.join(', ');
}

/** A list cut to `max` items, with a count of the rest. */
export const some = (list, max = 12) =>
  list.length > max ? `${list.slice(0, max).join(', ')}, … (${list.length - max} more)` : list.join(', ');
