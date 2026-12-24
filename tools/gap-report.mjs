#!/usr/bin/env node
// =============================================================================
// tools/gap-report.mjs — the gap audit: what the committed snapshot lacks, ranked, before
// any new source is added. Writes tools/gap-report.md (local, gitignored) and prints the
// ranking.
//
//   node tools/gap-report.mjs              # reads data/; TCGdex GraphQL once, then cached
//   node tools/gap-report.mjs --refresh    # fetch TCGdex's print data again
//   node tools/gap-report.mjs --offline    # no request at all; prints need the cache
//
// Reads:
//   data/sets.json, data/cat/{lang}/, data/jp-cat/, data/overrides.json,
//   data/print-overrides.json, data/img-index.json            the snapshot (committed)
//   TCGdex GraphQL, every English card's prints               7 keyless requests, cached
//                                                             in tools/.cache/tcgdex/
//   tools/.cache/tcgcsv/   TCGplayer's catalogue, as tools/tcgcsv-probe.mjs cached it;
//                          never fetched here. Without it, the committed
//                          tools/tcgcsv-baseline.json stands in for the card counts.
//   tools/.cache/ptcg-data/  pokemon-tcg-data, as tools/ptcg-data-probe.mjs cached it;
//                          never fetched here
//   tools/stamped-prints-report.md, tools/jumbo-prints-report.md  their "N left out"
//
// The report names TCGplayer's product lines, so it stays local like the probe reports.
// =============================================================================

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIGITAL_SERIES, LANGUAGES } from '../js/config.js';
import { enImageKey } from '../js/api/card-image-model.js';
import { lookupImage } from '../js/api/local-images.js';
import { readOverrides } from '../js/api/overrides-model.js';
import { readConfirmed, readPrintOverrides, rowPrint } from '../js/api/print-overrides-model.js';
import { compareCatalogue, groupCards, loose, matchByCards, matchGroups, ourSets } from './lib/tcgcsv.mjs';
import { catalogueIndex, overrideRows } from './lib/jumbo.mjs';
import { tcgdexEnglishPrints } from './lib/print-sources.mjs';
import { promoSetsOf, stampedPrintOf } from './lib/stamped.mjs';
import { productLine, stampWords } from './lib/product-lines.mjs';
import { compareJapanese } from './lib/jp-check.mjs';
import { readExtra } from './lib/override-files.mjs';
import { readSpeciesFile } from '../js/api/species-model.js';
import { numberKey } from '../js/api/overrides-model.js';
import {
  catalogueSets,
  numbersByLang,
  setCounts,
  languageSummary,
  matchPtcgSets,
  ptcgBySet,
  englishSetRows,
  scanGaps,
  jpImageGaps,
  printGaps,
  patternPrintGaps,
  rankGaps,
  table,
  ranges,
  some,
  ptcgImagesFor,
  FILED_ELSEWHERE,
} from './lib/gaps.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(ROOT, 'data');
const CACHE = resolve(ROOT, 'tools/.cache');
const PRINTS_CACHE = resolve(CACHE, 'tcgdex/en-prints.json');
const REPORT = resolve(ROOT, 'tools/gap-report.md');

const argv = process.argv.slice(2);
const refresh = argv.includes('--refresh');
const offline = argv.includes('--offline');

const readJSON = p => JSON.parse(readFileSync(p, 'utf8'));
const tryJSON = p => {
  try {
    return readJSON(p);
  } catch {
    return null;
  }
};
const SHARD = /^cards-[a-z0]\.json$/;
const shardRows = dir =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter(f => SHARD.test(f))
        .flatMap(f => readJSON(resolve(dir, f)).rows || [])
    : null;
const n = x => Number(x || 0).toLocaleString('en-US');
const LABEL = Object.fromEntries([...LANGUAGES.map(l => [l.code, l.label]), ['ja', 'Japanese']]);

// ── TCGdex: every English card's prints (cached) ──────────────────────────────

async function tcgdexPrints() {
  if (offline && (refresh || !existsSync(PRINTS_CACHE))) return null;
  return tcgdexEnglishPrints({ cache: PRINTS_CACHE, refresh });
}

// ── TCGplayer (cached by tools/tcgcsv-probe.mjs) ──────────────────────────────

function tcgplayer(sets, enRows, words, overrides) {
  const dir = resolve(CACHE, 'tcgcsv');
  const build = (existsSync(dir) ? readdirSync(dir).sort() : []).at(-1);
  const groupsFile = build && resolve(dir, build, 'tcgplayer__3__groups.json');
  if (!groupsFile || !existsSync(groupsFile)) return null;
  // As the probe counts them: a stamped print of a card of ours is that card's print.
  const index = catalogueIndex([...enRows, ...overrideRows(overrides)], { setSeries: sets.setSeries || {} });
  const opts = {
    counts: sets.counts || {},
    setNames: new Set(Object.values(sets.names?.en || {}).map(loose)),
    linePromos: promoSetsOf(sets.names?.en),
    words,
  };
  const mine = ourSets('en', { sets, rows: enRows });
  const groups = [];
  for (const g of readJSON(groupsFile).results || []) {
    const file = resolve(dir, build, `tcgplayer__3__${g.groupId}__products.json`);
    if (!existsSync(file)) return null;
    const products = readJSON(file).results || [];
    const c = groupCards(
      products.filter(p => !stampedPrintOf(p, g.name, index, opts)?.card),
      'en',
    );
    groups.push({ name: g.name, publishedOn: g.publishedOn, cards: c.theirs.size, theirs: c.theirs, numbered: c.numbered, products });
  }
  const withCards = groups.filter(g => g.theirs.size);
  const res = compareCatalogue(withCards, mine);
  const byGroup = matchGroups(withCards, mine);
  const byCards = matchByCards(withCards, mine, byGroup);
  const setOf = g => byGroup.get(g)?.id || byCards.groups.get(g) || null;
  return { build, groups: withCards, res, setOf };
}

// ── pokemon-tcg-data (cached by tools/ptcg-data-probe.mjs) ────────────────────

function ptcgData(sets) {
  const dir = resolve(CACHE, 'ptcg-data');
  const theirSets = tryJSON(resolve(dir, 'sets__en.json'));
  if (!Array.isArray(theirSets)) return null;
  const cards = new Map(theirSets.map(s => [s.id, tryJSON(resolve(dir, `cards__en__${s.id}.json`)) || []]));
  const match = matchPtcgSets(theirSets, sets, loose);
  return { bySet: ptcgBySet(theirSets, cards, match), unmatched: theirSets.filter(s => !match.get(s.id)) };
}

// ── TCGdex's Japanese list (cached by tools/jp-check.mjs) ─────────────────────

/**
 * What only TCGdex lists of the Japanese sets, or null without a cached answer:
 * `lists` set → its number keys ours lacks, `toAdd` Pokémon cards not in the overrides yet,
 * `sets` the sets we do not have.
 */
function tcgdexJapanese(jpSets, jpRows, overrides) {
  const cards = tryJSON(resolve(CACHE, 'tcgdex/ja-cards.json'));
  const species = readSpeciesFile(tryJSON(resolve(DATA, 'species.json')));
  if (!cards || !species || !jpSets) return null;
  const res = compareJapanese({ cards, sets: jpSets, rows: jpRows, catalog: species.catalog, speciesJa: species.native.JP });
  const added = new Set(overrides.filter(r => r.lang === 'ja').map(r => `${r.set}|${numberKey('ja', r.number)}`));
  const lists = new Map(),
    toAdd = [];
  for (const { key: set, pokemon, unnamed, other, misfiled } of res.sets) {
    lists.set(set, new Set([...pokemon, ...unnamed, ...other, ...misfiled].map(c => numberKey('ja', c.number))));
    const left = pokemon.filter(c => !added.has(`${set}|${numberKey('ja', c.number)}`)).length;
    if (left) toAdd.push(left);
  }
  const shown = new Set(readExtra(DATA).sets.map(s => s.code)); // data/jp-extra.json
  return { lists, toAdd, sets: res.unmatched.filter(s => !shown.has(s.id)) };
}

/** "…, 109 left out." in another tool's local report → 109, or null. */
function leftOut(file) {
  const m = existsSync(file) && readFileSync(file, 'utf8').match(/(\d+) left out/);
  return m ? Number(m[1]) : null;
}

// ── What the report reads ─────────────────────────────────────────────────────

/** Everything the ranking and the sections read, from the snapshot and the caches. */
async function gather() {
  const sets = readJSON(resolve(DATA, 'sets.json'));
  const skip = id => DIGITAL_SERIES.has(sets.setSeries?.[id]);
  const catalogues = new Map();
  for (const { code } of LANGUAGES) {
    const rows = shardRows(resolve(DATA, 'cat', code));
    if (rows)
      catalogues.set(
        code,
        catalogueSets(
          rows.filter(r => !skip(r[0])),
          code,
        ),
      );
  }
  const enRows = shardRows(resolve(DATA, 'cat/en')) || [];
  const en = catalogues.get('en') || new Map();
  const overrides = readOverrides(tryJSON(resolve(DATA, 'overrides.json')));
  const printRows = readPrintOverrides(tryJSON(resolve(DATA, 'print-overrides.json')));
  const jpSets = tryJSON(resolve(DATA, 'jp-cat/sets.json'))?.sets || null;
  const jpRows = shardRows(resolve(DATA, 'jp-cat')) || [];
  const imgIndex = tryJSON(resolve(DATA, 'img-index.json'));
  // An entry without a file records a scan the source does not have: that is a gap.
  const hosted = new Set(
    Object.entries(imgIndex?.images || {})
      .filter(([, e]) => Object.keys(e?.sizes || {}).length)
      .map(([k]) => k),
  );
  const hostedEn = (set, number) => !!lookupImage(imgIndex, enImageKey(set, number), 'low');
  const catBuilt = tryJSON(resolve(DATA, 'cat/index.json'))?.builtAt || '?';

  const catLangs = tryJSON(resolve(DATA, 'cat/index.json'))?.langs || {};
  const copied = Object.fromEntries(Object.entries(catLangs).map(([code, l]) => [code, l.copied?.sets || []]));
  const counts = setCounts(sets, numbersByLang(sets.names, catalogues, overrides), { jpSets, jpRows, overrides, skip, copied });
  const langs = languageSummary(counts);
  const gapsBySet = new Map(counts.result.gaps.filter(g => g.lang === 'en').map(g => [g.set, g]));

  const gql = await tcgdexPrints();
  const gqlById = new Map((gql?.cards || []).map(c => [c.id, c]));
  const prints = gql ? printGaps(en, gqlById, { confirmed: readConfirmed(tryJSON(resolve(DATA, 'reverse-check.json'))) }) : null;
  const tp = tcgplayer(sets, enRows, gql ? stampWords(gql.cards) : null, overrides);
  const baseline = tryJSON(resolve(ROOT, 'tools/tcgcsv-baseline.json'));
  const tcgplayerOnly = new Map(
    tp
      ? tp.res.diffs.filter(d => d.theirs.length).map(d => [d.id, d.theirs.map(t => t.number)])
      : Object.entries(baseline?.onlyTcgplayer || {}),
  );
  // With the prints added here: what is left is what neither lists.
  const withRows = new Map(gqlById);
  for (const r of printRows.filter(r => r.lang === 'en' && !r.absent && withRows.has(r.card))) {
    const c = withRows.get(r.card);
    withRows.set(r.card, { ...c, variants_detailed: [...(c.variants_detailed || []), rowPrint(r)] });
  }
  const patterns = tp && gql ? patternPrintGaps(tp.groups, tp.setOf, en, withRows) : null;
  const ptcg = ptcgData(sets);
  const enSets = englishSetRows(counts.entries, gapsBySet, en, { ptcg: ptcg?.bySet, tcgplayerOnly });
  const scans = new Map([...catalogues].map(([code, cat]) => [code, scanGaps(cat, code === 'en' ? hostedEn : undefined)]));
  const jpTcgdex = tcgdexJapanese(jpSets, jpRows, overrides);
  const jpHoles = g => (g.lang === 'ja' && jpTcgdex ? (g.missingNumbers || []).filter(x => jpTcgdex.lists.get(g.set)?.has(String(x))) : []);
  const jpScans = jpSets ? jpImageGaps(jpSets, jpRows, hosted) : null;
  const stampedLeft = leftOut(resolve(ROOT, 'tools/stamped-prints-report.md'));
  const jumboLeft = leftOut(resolve(ROOT, 'tools/jumbo-prints-report.md'));
  const ptcgOnly = enSets.filter(r => r.ptcgOnly.length);
  return {
    sets,
    skip,
    en,
    printRows,
    jpSets,
    hostedEn,
    catBuilt,
    catLangs,
    counts,
    langs,
    gql,
    prints,
    tp,
    tcgplayerOnly,
    patterns,
    ptcg,
    enSets,
    scans,
    jpTcgdex,
    jpHoles,
    jpScans,
    stampedLeft,
    jumboLeft,
    ptcgOnly,
  };
}

// ── The ranking ───────────────────────────────────────────────────────────────

/** Cards and whole sets that are not listed. */
function cardGaps({ counts, langs, tp, tcgplayerOnly, jpTcgdex, jpHoles, ptcgOnly }) {
  const items = [];
  const tpOnly = [...tcgplayerOnly].filter(([id]) => id !== 'jumbo');
  for (const l of langs) {
    const name = LABEL[l.lang] || l.lang;
    const others =
      l.lang === 'en'
        ? 'TCGdex upstream; second lists below'
        : l.lang === 'ja'
          ? 'no source: neither PokéWallet nor TCGdex lists them'
          : 'only TCGdex lists this language; no source in phases 2–4';
    // Japanese: less the holes TCGdex lists, which are ranked on their own below.
    const filled = counts.result.gaps
      .filter(g => g.lang === l.lang)
      .map(g => ({ all: g.missing + g.short, tcgdex: jpHoles(g).length }))
      .filter(g => g.tcgdex);
    items.push({
      area: 'cards',
      lang: name,
      what: 'cards missing from sets that have a card list (holes in the run, and cards other languages list)',
      count: l.holes + l.short - filled.reduce((s, g) => s + g.tcgdex, 0),
      sets: l.holeSets - filled.filter(g => g.tcgdex >= g.all).length,
      fill: others,
    });
    items.push({
      area: 'sets',
      lang: name,
      what: 'sets TCGdex names with no card list (their printed size)',
      count: l.noListCards,
      sets: l.noList,
      fill: others,
    });
  }
  if (jpTcgdex?.toAdd.length) {
    items.push({
      area: 'cards',
      lang: 'Japanese',
      what: 'Pokémon cards only TCGdex lists, not in data/overrides.json yet',
      count: jpTcgdex.toAdd.reduce((a, b) => a + b, 0),
      sets: jpTcgdex.toAdd.length,
      fill: 'tools/jp-check.mjs --issue N',
    });
  }
  if (jpTcgdex?.sets.length) {
    items.push({
      area: 'sets',
      lang: 'Japanese',
      what: `sets TCGdex lists that PokéWallet does not (${jpTcgdex.sets.map(s => s.id).join(', ')})`,
      count: jpTcgdex.sets.reduce((s, x) => s + x.cards, 0),
      sets: jpTcgdex.sets.length,
      fill: 'tools/jp-check.mjs --sets, once EXTRA_SETS names the set',
    });
  }
  if (tpOnly.length) {
    items.push({
      area: 'cards',
      lang: 'English',
      what: 'numbers TCGplayer lists in a set we have, that TCGdex lacks (Jumbo left out; includes numbering differences such as Classic Collection and Unown)',
      count: tpOnly.reduce((s, [, l]) => s + l.length, 0),
      sets: tpOnly.length,
      fill: 'TCGplayer via TCGCSV (check source today)',
    });
  }
  if (ptcgOnly.length) {
    items.push({
      area: 'cards',
      lang: 'English',
      what: 'numbers pokemon-tcg-data lists that TCGdex lacks',
      count: ptcgOnly.reduce((s, r) => s + r.ptcgOnly.length, 0),
      sets: ptcgOnly.length,
      fill: 'pokemon-tcg-data (phase 3)',
    });
  }
  if (tp) {
    const lines = tp.res.unmatched;
    items.push({
      area: 'sets',
      lang: 'English',
      what: 'products of TCGplayer product lines with no TCGdex set that are neither a print TCGdex lists nor one added here (distinct numbers)',
      count: lines.reduce((s, u) => s + (u.cards || 0), 0),
      sets: lines.length,
      fill: 'Bulbapedia (phase 9); why each is left: section 3',
    });
  }
  return items;
}

/** Scans. */
function imageGaps({ en, ptcg, hostedEn, scans, jpScans }) {
  const items = [];
  const ptcgImaged = ptcg ? ptcgImagesFor(en, ptcg.bySet, hostedEn) : null;
  for (const [code, s] of scans) {
    items.push({
      area: 'images',
      lang: LABEL[code] || code,
      what: code === 'en' ? 'cards with no scan at TCGdex nor hosted here' : 'cards TCGdex has no scan for',
      count: s.noScan,
      sets: s.sets.length,
      fill:
        code !== 'en'
          ? 'no source in phases 2–4'
          : ptcgImaged != null
            ? `pokemon-tcg-data has an image for ${n(ptcgImaged)} of them (tools/en-images.mjs)`
            : 'pokemon-tcg-data images (phase 3)',
    });
  }
  if (jpScans)
    items.push({
      area: 'images',
      lang: 'Japanese',
      what: 'cards with no hosted scan and no Limitless code',
      count: jpScans.none,
      sets: jpScans.sets.length,
      fill: 'PokéWallet (build-images) or Bulbapedia',
    });
  return items;
}

/** Prints of cards that are listed. */
function printItems({ prints, patterns, stampedLeft, jumboLeft, tcgplayerOnly }) {
  const items = [];
  const jumboOnly = tcgplayerOnly.get('jumbo')?.length || 0;
  if (prints) {
    const inferred = [...prints.inferred.values()].reduce((a, b) => a + b, 0);
    items.push({
      area: 'prints',
      lang: 'English',
      what: 'reverse holos inferred from rarity (BW, XY, SM) that TCGplayer does not confirm',
      count: inferred,
      sets: prints.inferred.size,
      fill: 'rerun tools/reverse-check.mjs, then Bulbapedia',
    });
    items.push({
      area: 'prints',
      lang: 'English',
      what: 'cards with no print data at all',
      count: prints.none.length + prints.unread.length,
      sets: new Set([...prints.none, ...prints.unread].map(id => id.replace(/-[^-]+$/, ''))).size,
      fill: 'TCGdex',
    });
  }
  if (patterns) {
    const miss = patterns.bySet.filter(p => p.missing.length);
    items.push({
      area: 'prints',
      lang: 'English',
      what: 'pattern and foil prints TCGplayer sells that neither TCGdex nor data/print-overrides.json has (Poké Ball, Master Ball, Energy, Cosmos, Cracked Ice…)',
      count: miss.reduce((s, p) => s + p.missing.length, 0),
      sets: new Set(miss.map(p => p.set)).size,
      fill: 'print overrides, like the stamped ones',
    });
  }
  if (stampedLeft)
    items.push({
      area: 'prints',
      lang: 'English',
      what: 'stamped prints TCGplayer lists that tools/stamped-prints.mjs left out outside those product lines (staff alone, basic Energy…)',
      count: stampedLeft,
      sets: null,
      fill: 'Bulbapedia (phase 4)',
    });
  if (jumboLeft)
    items.push({
      area: 'prints',
      lang: 'English',
      what: 'Jumbo products tools/jumbo-prints.mjs could not trace to one card',
      count: jumboLeft,
      sets: null,
      fill: 'by hand',
    });
  if (jumboOnly)
    items.push({
      area: 'prints',
      lang: 'English',
      what: 'Jumbo numbers TCGplayer lists (TCGdex files Jumbo as a print; 149 added as print overrides)',
      count: jumboOnly,
      sets: 1,
      fill: 'print overrides (tools/jumbo-prints.mjs)',
    });
  return items;
}

// ── The report ────────────────────────────────────────────────────────────────

function introLines({ sets, catBuilt, gql, tp, ptcg, scans, jpScans }, ranked) {
  const totalCards = [...scans.values()].reduce((s, x) => s + x.cards, 0) + (jpScans?.cards || 0);

  return [
    '# Gap report',
    '',
    `Built ${new Date().toISOString()} by \`tools/gap-report.mjs\`. Local only, never committed.`,
    '',
    'Sources: the committed snapshot (catalogue built ' +
      catBuilt +
      ', sets.json ' +
      (sets.builtAt || '?') +
      '); ' +
      (gql
        ? `TCGdex GraphQL print data fetched ${gql.fetchedAt}${gql.requests ? ` (${gql.requests} requests)` : ' (cached)'}; `
        : 'no TCGdex print data (offline, no cache); ') +
      (tp ? `TCGplayer build ${tp.build} (cached); ` : 'no TCGplayer cache (the committed baseline stands in for its counts); ') +
      (ptcg ? 'pokemon-tcg-data (cached).' : 'no pokemon-tcg-data cache.'),
    '',
    '## Ranked gaps',
    '',
    'Largest first. Count: the cards or prints a collector cannot tick today, or for images the cards shown as a ' +
      'placeholder. Sets: how many sets they are in.',
    '',
    ...table(
      ['>#', 'Area', 'Language', 'Gap', '>Count', '>Sets', 'Could be filled from'],
      ranked.map((g, i) => [i + 1, g.area, g.lang, g.what, n(g.count), g.sets ?? '', g.fill]),
    ),
    '',
    '### Not in the snapshot by design',
    '',
    `- **Prices**: none of the ${n(totalCards)} cards carries one. The app has never shown prices, and ` +
      "`docs/card-coverage-plan.md` lists them as out of scope. TCGdex's REST card detail now carries TCGplayer " +
      'and Cardmarket prices per print, updated daily; its GraphQL does not, so prices would cost one request per card.',
    "- **Print data outside English**: TCGdex's GraphQL answers in English. Master set shows the English card's " +
      "prints for every language; Single set gets each language's own prints live.",
    '',
  ];
}

function setCountLines({ counts, langs, catLangs, enSets, ptcg, ptcgOnly, jpHoles }) {
  const out = [];
  out.push(
    '## 1. Set counts',
    '',
    'Per language: the sets TCGdex names, the cards listed, the holes in sets that have a list (numbers 1..printed ' +
      "with no card), the cards other languages list beyond that (short), the sets shown from another language's list (copied, tools/lib/copied.mjs), and the sets with no list at all.",
    '',
    ...table(
      [
        'Language',
        '>Sets',
        '>With a list',
        '>Cards listed',
        '>Holes',
        '>Short',
        '>Sets with holes or short',
        '>Copied sets',
        '>Copied cards',
        '>No list',
        '>Cards in sets with no list',
        '>Unchecked',
      ],
      langs.map(l => [
        LABEL[l.lang] || l.lang,
        l.sets,
        l.withList,
        n(l.listed),
        n(l.holes),
        n(l.short),
        l.holeSets,
        l.copied,
        n(catLangs[l.lang]?.copied?.cards),
        l.noList,
        n(l.noListCards),
        l.unchecked,
      ]),
    ),
    '',
    `Empty sets TCGdex files elsewhere (${Object.keys(FILED_ELSEWHERE).join(', ')}) are not counted as sets with no list.`,
    '',
    '### English, every set',
    '',
    "Printed = TCGdex's official count. Full = the most cards any language lists for the set. PTCG = pokemon-tcg-data's " +
      'printedTotal / total. "Only PTCG" and "Only TCGplayer" are numbers those sources list that TCGdex does not; "PTCG fills" ' +
      "is how many of TCGdex's holes pokemon-tcg-data lists.",
    '',
    ...table(
      [
        'Set',
        'Name',
        '>Listed',
        '>Printed',
        '>Full',
        '>Holes',
        'Hole numbers',
        '>Short',
        '>PTCG',
        '>Only PTCG',
        '>PTCG fills',
        '>Only TCGplayer',
      ],
      [...enSets]
        .sort(
          (a, b) =>
            b.missing +
              b.short +
              b.ptcgOnly.length +
              b.tcgplayerOnly.length -
              (a.missing + a.short + a.ptcgOnly.length + a.tcgplayerOnly.length) || (a.set < b.set ? -1 : 1),
        )
        .map(r => [
          r.set,
          r.name,
          r.listed,
          r.printed ?? '',
          r.total ?? '',
          r.missing || '',
          r.listed
            ? ranges(r.missingNumbers)
            : FILED_ELSEWHERE[r.set]
              ? `none: ${FILED_ELSEWHERE[r.set]}`
              : r.printed
                ? 'no card list'
                : '',
          r.short || '',
          r.ptcgPrinted != null ? `${r.ptcgPrinted} / ${r.ptcgTotal}` : '',
          r.ptcgOnly.length || '',
          r.holesFilledByPtcg || '',
          r.tcgplayerOnly.length || '',
        ]),
    ),
    '',
  );
  if (ptcg?.unmatched.length)
    out.push(`pokemon-tcg-data sets that match none of ours: ${ptcg.unmatched.map(s => `${s.id} "${s.name}"`).join(', ')}.`, '');
  if (ptcgOnly.length) {
    out.push(
      'Numbers only pokemon-tcg-data lists:',
      '',
      ...ptcgOnly.map(r => `- **${r.set}** (${r.ptcgOnly.length}): ${some(r.ptcgOnly, 30)}`),
      '',
    );
  }
  for (const l of langs.filter(x => x.lang !== 'en')) {
    const mine = counts.result.gaps.filter(g => g.lang === l.lang && g.listed > 0 && (g.missing || g.short));
    if (!mine.length) continue;
    out.push(
      `### ${LABEL[l.lang] || l.lang}: sets with holes`,
      '',
      ...table(
        ['Set', 'Name', '>Listed', '>Printed', '>Full', '>Holes', '>Short', 'Hole numbers', ...(l.lang === 'ja' ? ['TCGdex lists'] : [])],
        mine
          .sort((a, b) => b.missing + b.short - (a.missing + a.short))
          .map(g => [
            g.set,
            g.name,
            g.listed,
            g.official,
            g.total ?? '',
            g.missing,
            g.short,
            g.missingNumbers ? ranges(g.missingNumbers) : '(not numbered)',
            ...(l.lang === 'ja' ? [ranges(jpHoles(g))] : []),
          ]),
      ),
      '',
    );
  }

  return out;
}

function cardLines({ scans, jpScans, prints, printRows, patterns }) {
  const out = [];
  out.push(
    '## 2. Cards',
    '',
    '### Scans',
    '',
    ...table(
      ['Language', '>Cards', '>No scan', '>Share', 'Sets with the most cards missing a scan'],
      [...scans].map(([code, s]) => [
        LABEL[code] || code,
        n(s.cards),
        n(s.noScan),
        s.cards ? `${((100 * s.noScan) / s.cards).toFixed(1)}%` : '',
        some(
          s.sets.map(x => `${x.set} ${x.noScan}/${x.cards}`),
          8,
        ),
      ]),
    ),
    '',
  );
  if (jpScans) {
    out.push(
      `Japanese: ${n(jpScans.cards)} cards; ${n(jpScans.local)} with a scan hosted here, ${n(jpScans.viaLimitless)} in a set with a ` +
        `Limitless code (the scan itself is not checked), ${n(jpScans.none)} with neither. Most: ${some(
          jpScans.sets.map(x => `${x.set} ${x.noScan}`),
          10,
        )}.`,
      '',
    );
  }
  if (prints) {
    out.push(
      '### Print data (English)',
      '',
      `${n(prints.cards)} catalogue cards. ${n(prints.cards - prints.none.length - prints.unread.length)} have print flags from TCGdex; ` +
        `${n(prints.special)} of them list special prints (stamps, patterns, Jumbo, shadowless…). ` +
        `${prints.none.length} have no flag set${prints.none.length ? ` (${some(prints.none, 20)})` : ''}; ` +
        `${prints.unread.length} were not in the GraphQL answer${prints.unread.length ? ` (${some(prints.unread, 20)})` : ''}.`,
      '',
      `Reverse holo inferred from rarity and not confirmed, per set: ${
        [...prints.inferred]
          .sort((a, b) => b[1] - a[1])
          .map(([s, c]) => `${s} ${c}`)
          .join(', ') || 'none'
      }.`,
      '',
      `Print overrides already added (data/print-overrides.json): ${printRows.length} rows — ` +
        `${printRows.filter(r => r.size === 'jumbo').length} Jumbo, ${printRows.filter(r => r.stamp && !r.size).length} stamped, ${printRows.filter(r => r.foil && !r.stamp).length} foils, ${printRows.filter(r => !r.size && !r.stamp && !r.foil).length} without their holo foil.`,
      '',
    );
  }
  if (patterns) {
    out.push(
      '### Pattern and foil prints against TCGplayer',
      '',
      'TCGplayer sells these as products of their own ("Budew (Poke Ball Pattern)"). Each is traced to our card by set, ' +
        `number and name; ${patterns.untraced} did not trace.`,
      '',
      ...table(
        ['Set', 'Print', '>TCGplayer', '>TCGdex has', 'TCGdex lacks'],
        patterns.bySet.map(p => [p.set, p.label, p.tcgplayer, p.tcgdex, some(p.missing, 10)]),
      ),
      '',
    );
  }

  return out;
}

function missingSetLines({ sets, skip, counts, langs, tp, enSets, jpSets }) {
  const out = [];
  out.push('## 3. Sets with no data', '');
  for (const l of langs) {
    const empty = counts.result.gaps.filter(g => g.lang === l.lang && g.listed === 0 && !FILED_ELSEWHERE[g.set]);
    if (empty.length)
      out.push(`- **${LABEL[l.lang] || l.lang}** (${empty.length}): ${empty.map(g => `${g.set} ${g.official}`).join(', ')}`);
  }
  out.push(
    '',
    `Not counted as gaps: ${Object.entries(FILED_ELSEWHERE)
      .map(([id, why]) => `${id}, as ${why}`)
      .join('; ')}.`,
    '',
  );
  const enIds = Object.keys(sets.names?.en || {}).filter(id => !skip(id));
  out.push('English sets another language does not name (whether they were printed in it is not checked):', '');
  for (const { code } of LANGUAGES.filter(l => l.code !== 'en' && !l.mirror)) {
    const theirs = sets.names?.[code] || {};
    const lacking = enIds.filter(id => !theirs[id]);
    if (lacking.length && lacking.length < enIds.length) out.push(`- **${LABEL[code]}** (${lacking.length}): ${some(lacking, 40)}`);
    else if (lacking.length) out.push(`- **${LABEL[code]}**: its own set ids, none shared with English`);
  }
  out.push('');
  if (tp) {
    out.push(
      '### TCGplayer product lines with no TCGdex set',
      '',
      ...table(
        ['Group', 'Released', '>Numbers left', 'Why'],
        tp.res.unmatched.map(u => [u.name, u.date, u.cards, productLine(u.name)?.why ?? 'no rule reads it']),
      ),
      '',
      `Our sets no TCGplayer group matched: ${tp.res.lonely.join(', ') || 'none'}.`,
      '',
    );
  }
  out.push(...kindsOfSetLines({ sets, enIds, enSets, jpSets, langs }));
  return out;
}

function kindsOfSetLines({ sets, enIds, enSets, jpSets, langs }) {
  const out = [];
  const named = [
    ['Promos', id => /promo/i.test(sets.names.en[id] || '')],
    ["McDonald's", id => /^mcd|mcdonald/i.test(id) || /mcdonald/i.test(sets.names.en[id] || '')],
    ['Trainer kits', id => /^tk-/.test(id)],
  ];
  out.push('### The kinds of set asked about', '');
  for (const [label, test] of named) {
    const ids = enIds.filter(test);
    const rows = enSets.filter(r => ids.includes(r.set));
    out.push(
      `- **${label}** (${ids.length} English sets, ${n(rows.reduce((s, r) => s + r.listed, 0))} cards listed): ` +
        (rows
          .filter(r => r.missing || r.short)
          .map(r =>
            r.listed ? `${r.set} lacks ${r.missing + r.short} of ${r.total ?? r.printed}` : `${r.set} has no card list (${r.printed})`,
          )
          .join(', ') || 'every one has a full list') +
        '.',
    );
  }
  if (jpSets) {
    const jl = langs.find(l => l.lang === 'ja');
    out.push(
      `- **Japanese** (${jpSets.length} sets in data/jp-cat/): ${n(jl?.listed)} cards; ${jl?.unchecked ?? 0} sets have no printed size ` +
        'to check against (promos, numberless sets).',
    );
  }
  out.push('');
  return out;
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const d = await gather();
  const ranked = rankGaps([...cardGaps(d), ...imageGaps(d), ...printItems(d)]);
  writeFileSync(REPORT, [...introLines(d, ranked), ...setCountLines(d), ...cardLines(d), ...missingSetLines(d)].join('\n'));

  console.log(`[gaps] ${ranked.length} gaps ranked; report: tools/gap-report.md (local only)`);
  for (const [i, g] of ranked.slice(0, 15).entries()) {
    console.log(`[gaps] ${String(i + 1).padStart(2)}. ${g.area.padEnd(6)} ${g.lang.padEnd(28)} ${n(g.count).padStart(7)}  ${g.what}`);
  }
}

main().catch(err => {
  console.error('[gaps] FAILED:', err);
  process.exit(1);
});
