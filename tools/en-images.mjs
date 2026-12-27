#!/usr/bin/env node
// =============================================================================
// tools/en-images.mjs — host scans of the English cards TCGdex has none for
// (docs/data-source-plan.md, Phase 5). The pictures are pokemon-tcg-data's, on
// images.pokemontcg.io, which may be retired, and Limitless TCG's for the sets it lacks
// (LIMITLESS_SETS): so copies go into img/en/ and the manifest
// data/img-index.json, next to the Japanese ones (js/api/local-images.js).
//
// Each PNG (about 150 KB) is saved as WebP at the same size, 245×342 or 274×381 (about 20 KB), encoded by an
// installed Chrome or Edge (tools/lib/webp.mjs). Which cards: tools/lib/en-images.mjs.
// A file that exists is never fetched again; a picture the site answers 404 for is recorded
// as `unavailable` and not asked for again.
//
// By hand, after tools/ptcg-data-probe.mjs. Needs no account.
// Run: node tools/en-images.mjs [--dry-run] [--max N]
// =============================================================================

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIGITAL_SERIES } from '../js/config.js';
import { rowHasScan } from '../js/api/catalog-model.js';
import { emptyIndex, imagePath, serializeIndex, sizesToFetch } from '../js/api/local-images.js';
import { readOverrides } from '../js/api/overrides-model.js';
import { LIMITLESS_SETS, planEnImages, planLimitlessImages, ptcgCardsBySet } from './lib/en-images.mjs';
import { matchPtcgSets } from './lib/gaps.mjs';
import { limitlessList } from './lib/limitless.mjs';
import { extFor, oversizeForLow } from './lib/pokewallet.mjs';
import { loose } from './lib/tcgcsv.mjs';
import { toWebp } from './lib/webp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(ROOT, 'data');
const CACHE = resolve(ROOT, 'tools/.cache/ptcg-data');
const INDEX_FILE = resolve(DATA, 'img-index.json');
const SOURCE = 'pokemon-tcg-data';
const AT_ONCE = 6,
  BATCH = 120;

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const max = args.includes('--max') ? Math.max(1, parseInt(args[args.indexOf('--max') + 1], 10) || 1) : Infinity;
const readJSON = f => JSON.parse(readFileSync(f, 'utf8'));
const say = s => console.log(`[en-images] ${s}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The picture, or null for a 404. Any other failure is tried three times, then stops the run. */
async function download(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'CardCoverageProbe/0.1' }, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return null;
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { stop: r.status === 403 || r.status === 429 });
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (e.stop || attempt === 3) throw new Error(`${new URL(url).host}: ${e.message}`, { cause: e });
      await sleep(1000 * attempt);
    }
  }
}

/** English cards TCGdex has no scan for, and the English cards added by hand. */
function cardsWithoutScan(sets) {
  const out = new Map();
  for (const f of readdirSync(resolve(DATA, 'cat/en')).filter(f => /^cards-[a-z0]\.json$/.test(f))) {
    for (const r of readJSON(resolve(DATA, 'cat/en', f)).rows) {
      if (rowHasScan(r) || DIGITAL_SERIES.has(sets.setSeries?.[r[0]])) continue;
      out.set(`${r[0]}-${r[1]}`, { set: r[0], number: r[1], name: r[2] });
    }
  }
  for (const r of readOverrides(readJSON(resolve(DATA, 'overrides.json')))) {
    if (r.lang === 'en') out.set(`${r.set}-${r.number}`, { set: r.set, number: r.number, name: r.name });
  }
  return [...out.values()];
}

/** What Limitless has of the cards `left` without a picture, and what is left then. */
async function fromLimitless(cards, left) {
  const ids = new Set(left.map(l => l.id));
  const open = cards.filter(c => ids.has(`${c.set}-${c.number}`));
  const wanted = Object.keys(LIMITLESS_SETS).filter(id => open.some(c => c.set === id));
  const lists = new Map(await Promise.all(wanted.map(async id => [id, await limitlessList(LIMITLESS_SETS[id].code)])));
  const more = planLimitlessImages(open, lists).map(p => ({ ...p, source: 'limitless' }));
  const found = new Set(more.map(p => p.id));
  return { more, left: left.filter(l => !found.has(l.id)) };
}

async function main() {
  if (!existsSync(resolve(CACHE, 'sets__en.json')))
    throw new Error('pokemon-tcg-data is not cached: run node tools/ptcg-data-probe.mjs first');
  const sets = readJSON(resolve(DATA, 'sets.json'));
  const theirSets = readJSON(resolve(CACHE, 'sets__en.json'));
  const theirCards = new Map(theirSets.map(s => [s.id, readJSON(resolve(CACHE, `cards__en__${s.id}.json`))]));
  const cards = cardsWithoutScan(sets);
  const first = planEnImages(cards, ptcgCardsBySet(theirSets, theirCards, matchPtcgSets(theirSets, sets, loose)));
  const { more, left } = await fromLimitless(cards, first.left);
  const plan = [...first.plan.map(p => ({ ...p, source: SOURCE })), ...more];
  if (new Set(plan.map(p => p.key.toLowerCase())).size !== plan.length) throw new Error('two cards would share one file');

  // Unreadable is an error, not a fresh start: the Japanese entries are in the same file.
  const idx = existsSync(INDEX_FILE) ? readJSON(INDEX_FILE) : emptyIndex();
  const onDisk = p => (size, ext) => existsSync(resolve(ROOT, imagePath(p.key, size, ext)));
  const todo = plan.filter(p => sizesToFetch(idx.images[p.key], ['low'], onDisk(p)).length).slice(0, max);
  const why = {};
  for (const l of left) (why[l.why] ??= []).push(l.id);
  say(`${cards.length} English cards without a scan: a picture for ${plan.length}, none for ${left.length}; ${todo.length} to fetch`);
  for (const [k, ids] of Object.entries(why))
    say(`  ${k}: ${ids.length} (${[...new Set(ids.map(i => i.slice(0, i.lastIndexOf('-'))))].join(', ')})`);
  if (dryRun || !todo.length) return;

  const today = new Date().toISOString().slice(0, 10);
  const seen = new Map(); // picture → the card it came for
  let files = 0,
    bytes = 0,
    missing = 0,
    skipped = 0;
  const skip = (p, reason) => {
    say(`  ${p.id} left out: ${reason}`);
    skipped++;
  };
  try {
    for (let at = 0; at < todo.length; at += BATCH) {
      const batch = todo.slice(at, at + BATCH);
      const png = new Array(batch.length);
      let next = 0;
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          while (next < batch.length) {
            const i = next++;
            png[i] = await download(batch[i].url);
          }
        }),
      );
      const good = [];
      batch.forEach((p, i) => {
        if (!png[i]) {
          idx.images[p.key] = { sizes: {}, source: p.source, fetched: today, unavailable: ['low'] };
          missing++;
          return;
        }
        // One picture for two cards is a stand-in (a card back), not a scan.
        const hash = createHash('sha256').update(png[i]).digest('hex');
        const twin = seen.get(hash);
        seen.set(hash, p.id);
        if (extFor(null, png[i]) !== 'png') skip(p, 'not a PNG');
        else if (oversizeForLow(png[i])) skip(p, 'larger than low-res');
        else if (twin) skip(p, `the same picture as ${twin}`);
        else good.push({ ...p, png: png[i] });
      });
      const webp = await toWebp(good.map(p => p.png));
      good.forEach((p, i) => {
        if (!webp[i]) {
          skip(p, 'could not be read');
          return;
        }
        const file = resolve(ROOT, imagePath(p.key, 'low', 'webp'));
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, webp[i]);
        idx.images[p.key] = { sizes: { low: 'webp' }, source: p.source, fetched: today };
        files++;
        bytes += webp[i].length;
      });
    }
  } finally {
    if (files || missing) writeFileSync(INDEX_FILE, serializeIndex(idx, new Date().toISOString()));
    say(`${files} file(s), ${(bytes / 1e6).toFixed(1)} MB; ${missing} not on the site, ${skipped} left out`);
  }
}

main().catch(err => {
  console.error(`[en-images] ${err.message}`);
  process.exit(1);
});
