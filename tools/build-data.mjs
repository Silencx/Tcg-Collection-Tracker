#!/usr/bin/env node
// =============================================================================
// tools/build-data.mjs — pre-build the static data snapshots the app serves.
//
// Reads set metadata for every set and, for each Pokémon on the list, its EN cards from
// TCGdex and its Japanese entries from Bulbapedia. Writes:
//   data/sets.json          set names, dates, symbols, logos, counts, series (all languages)
//   data/cards/<slug>.json  one EN card shard per Pokémon
//   data/jp/<slug>.json     one Bulbapedia JP shard per Pokémon
//   data/index.json         exact Pokémon name → shard filename
// and ends with a coverage summary in the log — every set, per language, where we list
// fewer cards than the set has — plus the full table in tools/coverage-report.md (local).
// The app reads these first (instant, no rate limits, any number of users) and only
// hits the live API for what they lack or on a user-triggered refresh.
//
// It imports the SAME tcgdex provider the browser uses, so the snapshot shape can
// never drift from the live shape. Requires Node 18+ (global fetch) and network access.
// Run: `node tools/build-data.mjs` (or `npm run build-data`); CI runs it weekly. It takes
// no arguments: to build more Pokémon, add them to data/prebuilt.json (or use the
// workflow's `add` input). A one-off list would rewrite data/index.json to just that
// list, and committing it would drop every other Pokémon's shards from the snapshot.
// =============================================================================

import { writeFileSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { DEFAULT_POKEMON, SCHEMA_VERSION, DIGITAL_SERIES } from '../js/config.js';
import { getCards, getSetMeta } from '../js/api/providers/tcgdex.js';
import { readSpeciesFile } from '../js/api/species-model.js';
import { dexByNameFrom } from '../js/api/match-model.js';
import { fetchJpRawByName } from '../js/api/bulba-jp.js';
import { uniqueSlug } from '../js/slug.js';
import { planJpSnapshot } from './lib/jp-keep.mjs';
import { stampBuiltAt } from './lib/built-at.mjs';
import { findGaps, tcgdexEntries, jpEntries, summaryLines, reportMarkdown } from './lib/coverage.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = resolve(ROOT, 'data');
// Local only (gitignored): the full gap table behind the build log's coverage summary.
const COVERAGE_REPORT = resolve(ROOT, 'tools', 'coverage-report.md');

// Which Pokémon to build.
//   1. data/prebuilt.json — the checked-in list the weekly job builds, which is how
//      coverage grows by PR rather than by editing this file
//   2. otherwise DEFAULT_POKEMON (the demo list)
function resolvePokemon() {
  const listFile = resolve(DATA_DIR, 'prebuilt.json');
  if (existsSync(listFile)) {
    try {
      const arr = JSON.parse(readFileSync(listFile, 'utf8'));
      if (Array.isArray(arr) && arr.length) return arr.map(String);
    } catch (e) {
      console.warn('[build-data] data/prebuilt.json unreadable, using defaults:', e.message);
    }
  }
  return [...DEFAULT_POKEMON];
}

const POKEMON = resolvePokemon();

const writeJSON = (file, obj) => writeFileSync(resolve(DATA_DIR, file), JSON.stringify(obj));
// null for a missing or unparseable file: either way there is no committed copy to keep.
const readJSON = file => {
  try {
    return JSON.parse(readFileSync(resolve(DATA_DIR, file), 'utf8'));
  } catch {
    return null;
  }
};
// An unchanged body is written back byte for byte, stamp included (tools/lib/built-at.mjs),
// so a week that found nothing new gives the refresh job nothing to commit.
const writeData = (file, body) => writeJSON(file, stampBuiltAt(body, readJSON(file), body.builtAt));
// TCGdex answers in no fixed order: three weekly builds in a row committed the same cards
// reshuffled. Shard order means nothing to the app, so pin it.
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

async function main() {
  console.log(`[build-data] Pokémon (${POKEMON.length}): ${POKEMON.join(', ')}`);

  // Set metadata FIRST: its setSeries map is what the card index needs to build the
  // image URL of a card TCGdex lists without one (see tcgdex.getCards).
  //
  // allEnSets, NOT the set ids these cards happen to touch. snapshot.getSetMeta rejects
  // a date map with ANY gap (a missing date collapses a set to the 1999 sort fallback,
  // i.e. one giant fake era), so deriving the list from the build's own Pokémon made the
  // snapshot a guaranteed miss for every visitor who picked something else — 20 dates
  // against 214 set names. They then paid the full live cost: nine /sets sweeps plus up
  // to ~200 pooled detail calls, the slowest thing in the boot path. One bounded weekly
  // cost here removes it for everybody, pre-built Pokémon or not.
  console.log('[build-data] fetching set metadata from TCGdex (all EN sets)…');
  // The sweep reads every set's card list in every language for its date; keep the card
  // numbers for the coverage report at the end. A set whose request failed is absent.
  const setNumbers = {};
  const meta = await getSetMeta({
    allEnSets: true,
    withSeries: true,
    onDetail: (lang, id, s) => {
      if (!Array.isArray(s?.cards)) return;
      (setNumbers[lang] ||= {})[id] = s.cards.map(c =>
        String(
          c?.localId ??
            String(c?.id ?? '')
              .split('-')
              .pop(),
        ),
      );
    },
  });
  const langCount = Object.keys(meta.names || {}).length;
  const nameCount = Object.keys(meta.names?.en || {}).length;
  const allIds = new Set(Object.values(meta.names || {}).flatMap(m => Object.keys(m)));
  const dateCount = Object.keys(meta.dates || {}).length;
  const countCount = Object.keys(meta.counts || {}).length;
  const logoCount = Object.keys(meta.logos || {}).length;
  const serieCount = Object.keys(meta.setSeries || {}).length;
  const emptyByLang = Object.entries(meta.lang || {})
    .map(([c, v]) => `${c}:${(v.noCards || []).length}`)
    .filter(s => !s.endsWith(':0'));
  console.log(
    `[build-data]   → ${langCount} languages, ${allIds.size} set ids ` +
      `(${nameCount} EN), ${dateCount} dates, ${countCount} counts, ${logoCount} logos, ` +
      `${serieCount} series-mapped`,
  );
  if (emptyByLang.length) console.log(`[build-data]   → sets with no card list: ${emptyByLang.join(' ')}`);
  // TCGdex's zh-cn list holds copies of the Traditional Chinese sets, and twins and a
  // repeat of its own, and four Asian lists hold Simplified Chinese sets;
  // js/api/set-list-model.js leaves them out.
  for (const [code, c] of Object.entries(meta.cleaned || {})) {
    if (c.missing) {
      console.warn(`[build-data]   ! ${code}: no ${c.missing} set list to tell its copies apart, so no ${code} sets are written this week`);
    } else if (c.copies.length || c.twins.length || c.repeats.length) {
      console.log(
        `[build-data]   → ${code}: left out ${c.copies.length} copies of other languages' sets (${c.copies.join(', ')}), ` +
          `${c.twins.length} lowercase twins (${c.twins.join(', ')}), ${c.repeats.length} repeated ids (${c.repeats.join(', ')})`,
      );
    }
    if (c.foreign.length)
      console.log(`[build-data]   → ${code}: left out ${c.foreign.length} Simplified Chinese sets (${c.foreign.join(', ')})`);
  }

  // ── CANARIES ──
  // The additive sets.json shape rests on two measured invariants. Both hold today (0
  // hits); a hit means TCGdex changed something and the flat maps have started lying.
  const unmapped = [...allIds].filter(id => !meta.setSeries?.[id]);
  if (unmapped.length) {
    console.warn(
      `[build-data]   ! ${unmapped.length} set(s) have no series and will fall into ` + `"Other sets": ${unmapped.slice(0, 8).join(', ')}`,
    );
  }
  // A LATIN-script language disagreeing on a date would mean the flat `dates` map is no
  // longer safe to share, and per-language date overrides are needed for it too.
  for (const code of ['de', 'fr', 'es', 'it', 'pt']) {
    const over = Object.keys(meta.lang?.[code]?.dates || {});
    if (over.length) {
      console.warn(
        `[build-data]   ! ${code} disagrees with EN on ${over.length} release date(s) ` +
          `— the shared flat date map may no longer be safe: ${over.slice(0, 5).join(', ')}`,
      );
    }
  }
  if (dateCount < nameCount) {
    console.warn(
      `[build-data]   ! ${nameCount - dateCount} EN set(s) have no release date; ` +
        'snapshot.getSetMeta will miss for anyone whose cards land in one of them',
    );
  }
  // getSetMeta swallows every failed request, so a TCGdex outage comes back as empty
  // maps, not an error. Writing those would wipe data/sets.json for every visitor.
  if (!nameCount) throw new Error('TCGdex returned no EN set names; nothing written');
  const setSeries = meta.setSeries || {};

  // Slugs are fixed up front: both keep-guards below have to read each Pokémon's
  // COMMITTED shards before anything is written over them.
  const taken = new Set();
  const slugs = POKEMON.map(name => uniqueSlug(name, taken));

  // ── EN CARD SHARDS ──
  // Each shard is fetched INDEPENDENTLY. getCards dedups a shared cameo ("Seedot &
  // Nuzleaf-GX") onto the first-listed Pokémon, so one combined fetch sliced per Pokémon
  // would leave that card out of the other's shard — and a visitor who asked for only
  // that Pokémon would get fewer cards from the snapshot than from a live fetch.
  //
  // A failed fetch keeps the committed shard (same identity test as the JP guard below);
  // with none committed, no shard is written and visitors fetch that Pokémon live. If
  // EVERY fetch fails, TCGdex is down: stop before anything is written.
  // Matched by Pokédex number like the app's catalogue and live search (match-model.js);
  // without data/species.json, by name alone.
  const dexByName = dexByNameFrom(readSpeciesFile(readJSON('species.json'))?.catalog);
  console.log('[build-data] fetching card shards from TCGdex…');
  const shards = [];
  for (const [i, name] of POKEMON.entries()) {
    try {
      shards.push({ cards: (await getCards([name], { setSeries, dexByName })).sort(byId) });
    } catch (e) {
      const prev = readJSON(`cards/${slugs[i]}.json`);
      const kept = prev?.builtAt && prev.pokemon === name && Array.isArray(prev.cards) ? prev.cards : null;
      console.warn(
        `[build-data]   ! ${name}: card fetch failed (${e.message}); ` +
          (kept ? `keeping the committed ${kept.length} cards` : 'no committed shard, so none is written'),
      );
      shards.push({ cards: null, kept });
    }
  }
  if (!shards.some(s => s.cards)) throw new Error('every TCGdex card fetch failed; nothing written');
  // Variants are best effort in the provider (a footer badge must never cost the card
  // list), so a GraphQL outage would quietly bake a snapshot with no badges at all. Say so.
  const fresh = [...new Map(shards.flatMap(s => s.cards || []).map(c => [c.id, c])).values()];
  const noVariants = fresh.filter(c => !c.variants);
  const inferred = fresh.filter(c => c.variants?.inferred).length;
  console.log(
    `[build-data]   → ${fresh.length} cards; variants on ${fresh.length - noVariants.length}/${fresh.length} ` +
      `(${inferred} BW/XY/SM reverse holo inferred)`,
  );
  if (noVariants.length) {
    console.warn(
      `[build-data]   ! ${noVariants.length} card(s) have no variant data: ` +
        noVariants
          .slice(0, 8)
          .map(c => c.id)
          .join(', '),
    );
  }

  console.log('[build-data] fetching Japanese cards from Bulbapedia…');
  const jpResults = await fetchJpRawByName(POKEMON);
  const jpFailed = jpResults.filter(r => !r.ok).length;
  console.log(
    `[build-data]   → ${jpResults.reduce((n, r) => n + r.entries.length, 0)} JP entries` +
      (jpFailed ? ` (${jpFailed}/${POKEMON.length} fetch(es) FAILED)` : ''),
  );

  // ── JP: NEVER TRADE COMMITTED DATA FOR A BAD FETCH ──
  // A blocked Bulbapedia used to come back as "no JP cards" and get committed as such
  // (61 entries → 0 on 2026-09-14). See tools/lib/jp-keep.mjs for the rule. A shard only
  // counts as committed data under the same test snapshot.js applies (builtAt + array),
  // plus the name: reordering data/prebuilt.json can hand a colliding slug ("nidoran-2")
  // to the other Nidoran, and keeping that file would file one's cards under the other.
  const previousJp = {};
  POKEMON.forEach((name, i) => {
    const prev = readJSON(`jp/${slugs[i]}.json`);
    previousJp[name] = prev?.builtAt && prev.pokemon === name && Array.isArray(prev.jpCardsData) ? prev.jpCardsData : null;
  });
  const jp = planJpSnapshot(POKEMON, jpResults, previousJp);
  POKEMON.forEach((name, i) => {
    const { warning } = jp.shards[name];
    if (warning) console.warn(`[build-data]   ! JP ${name}: ${warning} — data/jp/${slugs[i]}.json`);
  });

  const builtAt = new Date().toISOString();
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(resolve(DATA_DIR, 'cards'), { recursive: true });
  mkdirSync(resolve(DATA_DIR, 'jp'), { recursive: true });

  // `counts` is the DENOMINATOR for single-set mode ("47 / 165 collected"), and it costs
  // nothing to ship: cardCount is already on every entry of the /sets response this
  // build reads for names and dates.
  //
  // dates/symbols/logos/counts stay FLAT `{setId: value}` maps and are the UNION across
  // languages — see the shape note on tcgdex.getSetMeta. `lang` carries only the values
  // that differ from them, which is why this file is ~94 KB and not ~275 KB.
  // noCards is filled as parallel requests come back, so its order changes run to run.
  for (const l of Object.values(meta.lang || {})) l.noCards?.sort();
  writeData('sets.json', {
    schemaVersion: SCHEMA_VERSION,
    builtAt,
    names: meta.names,
    dates: meta.dates,
    symbols: meta.symbols,
    logos: meta.logos,
    counts: meta.counts,
    setSeries: meta.setSeries,
    series: meta.series,
    lang: meta.lang,
  });

  // ── PER-POKÉMON SHARDS ──
  // index.json lists every Pokémon; a shard file that is missing is simply a miss at
  // runtime (snapshot.getCardsPartial), and the visitor fetches that Pokémon live.
  const index = { schemaVersion: SCHEMA_VERSION, builtAt, pokemon: {} };
  for (const [i, name] of POKEMON.entries()) {
    const slug = slugs[i];
    index.pokemon[name] = slug;
    // A kept card shard is left byte-identical, like a kept JP shard below.
    const { cards: own, kept } = shards[i];
    if (own) writeData(`cards/${slug}.json`, { schemaVersion: SCHEMA_VERSION, builtAt, pokemon: name, cards: own });
    // A kept JP shard is left byte-identical (not rewritten with a new builtAt), so a
    // blocked run produces no data/jp* diff for the weekly job to commit.
    const jpShard = jp.shards[name];
    if (jpShard.write) {
      writeData(`jp/${slug}.json`, { schemaVersion: SCHEMA_VERSION, builtAt, pokemon: name, jpCardsData: jpShard.entries });
    }
    console.log(
      `[build-data]   shard ${slug}: ` +
        (own ? `${own.length} cards, ` : kept ? `${kept.length} cards (KEPT, not refreshed), ` : 'no card shard (fetch failed), ') +
        (jpShard.write
          ? `${jpShard.entries.length} JP`
          : jpShard.entries
            ? `${jpShard.entries.length} JP (KEPT, not refreshed)`
            : 'no JP shard (fetch failed)'),
    );
  }
  writeData('index.json', index);

  const jpKept = POKEMON.filter(n => !jp.shards[n].write);
  const cardsWritten = shards.filter(s => s.cards).length;
  console.log(
    `[build-data] wrote sets.json, index.json + ${cardsWritten} card shard(s), ` +
      `${POKEMON.length - jpKept.length} JP shard(s) @ ${builtAt}`,
  );
  if (cardsWritten < POKEMON.length) {
    console.warn(
      `[build-data] ! EN cards NOT refreshed for ${POKEMON.length - cardsWritten}/${POKEMON.length} ` +
        'Pokémon; see the card warnings above',
    );
  }
  if (jpKept.length) {
    console.warn(
      `[build-data] ! JP data NOT refreshed for ${jpKept.length}/${POKEMON.length} ` +
        `Pokémon (${jpKept.join(', ')}); committed copies kept — see the JP warnings above`,
    );
  }

  reportCoverage(meta, setNumbers, builtAt);
}

// ── COVERAGE ──
// Every set we list fewer cards for than the set has, per language (tools/lib/coverage.mjs):
// TCGdex's card lists from the sweep above, and the committed Japanese catalogue. Reporting
// only, after everything is written: it never changes data/ and never fails the build.
function reportCoverage(meta, setNumbers, builtAt) {
  try {
    const entries = tcgdexEntries(meta, setNumbers, { skip: id => DIGITAL_SERIES.has(meta.setSeries?.[id]) });
    const jp = readJpCatalogue();
    if (jp) entries.push(...jpEntries(jp.sets, jp.rows));
    else console.log('[coverage] no Japanese catalogue in data/jp-cat/; Japanese sets not checked');
    // The sets the app shows a copied list for, as of the last catalogue build.
    const langs = readJSON('cat/index.json')?.langs || {};
    const copied = Object.fromEntries(Object.entries(langs).map(([code, l]) => [code, l.copied?.sets || []]));
    const result = findGaps(entries, { copied });
    for (const line of summaryLines(result)) console.log(line);
    writeFileSync(COVERAGE_REPORT, reportMarkdown(result, { builtAt }));
    console.log('[coverage] full table: tools/coverage-report.md (local only)');
  } catch (e) {
    console.warn(`[coverage] ! report failed (${e.message}); the data above is unaffected`);
  }
}

/** data/jp-cat/ as {sets, rows}, or null when it is missing or unreadable. */
function readJpCatalogue() {
  const sets = readJSON('jp-cat/sets.json')?.sets;
  if (!Array.isArray(sets)) return null;
  const rows = [];
  for (const f of readdirSync(resolve(DATA_DIR, 'jp-cat'))) {
    if (/^cards-.+\.json$/.test(f)) rows.push(...(readJSON(`jp-cat/${f}`)?.rows || []));
  }
  return { sets, rows };
}

main().catch(err => {
  console.error('[build-data] FAILED:', err);
  process.exit(1);
});
