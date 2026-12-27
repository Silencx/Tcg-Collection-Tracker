#!/usr/bin/env node
// =============================================================================
// tools/build-looks.mjs — data/looks.json: which English and Japanese cards have the same
// picture, for a master set's view by picture.
//
//   npm run build-looks            compare the cards that are new since the last run
//   npm run build-looks -- --all   compare everything again (about 65,000 scans)
//
// No source says this, so the scans themselves are compared (tools/lib/looks.mjs): a small
// copy of each from TCGdex, Limitless or img/. Needs Chrome or Edge to read them. A new card
// is compared with the older ones of its Pokémon, so their scans are read again; the copies
// are kept in tools/.cache/looks/ on this computer. tools/looks-seen.json has the cards
// already compared, since a card on its own is not in data/looks.json. A run reads MOST scans
// at most; what is left waits for the next one.
// =============================================================================

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { enImageKey } from '../js/api/card-image-model.js';
import { rowDexIds, rowHasScan, rowVia } from '../js/api/catalog-model.js';
import { limitlessJpUrl, tcgdexAssetBase, tcgdexSerieSegment } from '../js/api/images.js';
import { jpCardId, jpImageKeyFor } from '../js/api/jp-model.js';
import { imagePath } from '../js/api/local-images.js';
import { readLooks } from '../js/api/looks-model.js';
import { readSpeciesFile } from '../js/api/species-model.js';
import { ASIAN } from './lib/asian-dex.mjs';
import { stampBuiltAt } from './lib/built-at.mjs';
import { runPage } from './lib/headless.mjs';
import { AREA, COPY_BYTES, HEIGHT, WIDTH, groupsOf, packIds, packLooks, poolsBy, samePairs } from './lib/looks.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...path) => resolve(ROOT, ...path);
const OUT = at('data', 'looks.json');
const SEEN = at('tools', 'looks-seen.json');
const CACHE = at('tools', '.cache', 'looks');
const MOST = 8000;
const BATCH = 48;
const MIN_OLDER = 0.9;

const all = process.argv.includes('--all');
const readJson = (...path) => JSON.parse(readFileSync(at(...path), 'utf8'));
const shardRows = dir =>
  readdirSync(at(dir))
    .filter(f => /^cards-.+\.json$/.test(f))
    .flatMap(f => readJson(dir, f).rows);

/** Every card with a scan to look at: [{id, pools, src}]. `src` on img/ is a file here. */
function candidates() {
  const { setSeries } = readJson('data', 'sets.json');
  const hosted = existsSync(at('data', 'img-index.json')) ? readJson('data', 'img-index.json').images : {};
  const pools = poolsBy(readSpeciesFile(readJson('data', 'species.json')).catalog);
  const local = key => (hosted[key]?.sizes?.low ? imagePath(key, 'low', hosted[key].sizes.low) : null);
  const out = [];
  for (const row of shardRows('data/cat/en')) {
    const [set, number, name] = row,
      serie = tcgdexSerieSegment(set, setSeries);
    if (rowVia(row) || serie === 'tcgp') continue; // Pocket's cards are in no list of ours
    const src = rowHasScan(row) ? `${tcgdexAssetBase('en', serie, set, number)}/low.webp` : local(enImageKey(set, number));
    if (src) out.push({ id: `${set}-${number}`, pools: pools(name, rowDexIds(row)), src });
  }
  const jpSets = new Map(readJson('data', 'jp-cat', 'sets.json').sets.map(s => [s.key, s]));
  for (const [set, number, name, , numKey] of shardRows('data/jp-cat')) {
    const code = jpSets.get(set)?.limitless,
      src = local(jpImageKeyFor(set, numKey)) || limitlessJpUrl(code, number)?.replace('_SM.png', '_XS.png');
    if (src) out.push({ id: jpCardId(set, numKey), pools: pools(name), src });
  }
  return [...new Map(out.map(c => [c.id, c])).values()];
}

// ── Copies ────────────────────────────────────────────────────────────────────
const page = `<!doctype html><script type="module">
const size = ${COPY_BYTES};
const work = async () => {
  const c = new OffscreenCanvas(${WIDTH}, ${HEIGHT}), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  for (;;) {
    const r = await fetch('next');
    if (r.status !== 200) return;
    const { n, src } = await r.json();
    const out = new Uint8Array(src.length * (size + 1));
    for (const [i, url] of src.entries()) {
      try {
        const got = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!got.ok) continue;
        const bmp = await createImageBitmap(await got.blob());
        g.drawImage(bmp, 0, 0, ${WIDTH}, ${HEIGHT});
        bmp.close();
        const px = g.getImageData(${AREA.x}, ${AREA.y}, ${AREA.w}, ${AREA.h}).data;
        let to = i * (size + 1);
        out[to++] = 1;
        for (let p = 0; p < px.length; p += 4) { out[to++] = px[p]; out[to++] = px[p + 1]; out[to++] = px[p + 2]; }
      } catch {}
    }
    await fetch('done?n=' + n, { method: 'POST', body: out });
  }
};
await Promise.all(Array.from({ length: 12 }, work));
</script>`;

/** The copies kept from earlier runs: id → copy. */
function keptCopies() {
  const ids = at(CACHE, 'ids.txt'),
    out = new Map();
  if (!existsSync(ids)) return out;
  const data = readFileSync(at(CACHE, 'copies.bin'));
  readFileSync(ids, 'utf8')
    .split('\n')
    .filter(Boolean)
    .forEach((id, i) => {
      const copy = data.subarray(i * COPY_BYTES, (i + 1) * COPY_BYTES);
      if (copy.length === COPY_BYTES) out.set(id, copy);
    });
  return out;
}

/** A scan's bytes; empty when it does not come. */
const scanFrom = url =>
  fetch(url, { signal: AbortSignal.timeout(15_000) })
    .then(async r => (r.ok ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0)))
    .catch(() => Buffer.alloc(0));

/** Reads the scans of `cards`, and keeps the copies. A scan that does not come is left out. */
async function readCopies(cards, copies) {
  const batches = Array.from({ length: Math.ceil(cards.length / BATCH) }, (_, i) => cards.slice(i * BATCH, (i + 1) * BATCH));
  if (!batches.length) return;
  mkdirSync(CACHE, { recursive: true });
  let next = 0,
    done = 0;
  // Limitless lets no page read its scans, so those are fetched here.
  const far = cards.filter(c => c.src.includes('//limitless')).map(c => c.src),
    farAt = new Map(far.map((src, i) => [src, `far/${i}`]));
  const files = new Map(cards.filter(c => c.src.startsWith('img/')).map(c => [c.src, at(c.src)]));
  await runPage(page, async (path, query, body, res, finish) => {
    if (path.startsWith('far/')) return void res.writeHead(200).end(await scanFrom(far[Number(path.slice(4))]));
    if (files.has(path)) return void res.writeHead(200).end(existsSync(files.get(path)) ? readFileSync(files.get(path)) : '');
    if (path === 'next') {
      if (next >= batches.length) return void res.writeHead(204).end();
      const n = next++;
      return void res
        .writeHead(200, { 'cache-control': 'no-store' })
        .end(JSON.stringify({ n, src: batches[n].map(c => farAt.get(c.src) || c.src) }));
    }
    res.writeHead(204).end();
    if (path !== 'done') return;
    const ids = [],
      data = [];
    batches[Number(query.get('n'))].forEach((c, i) => {
      const from = i * (COPY_BYTES + 1);
      if (body[from] !== 1) return;
      const copy = body.subarray(from + 1, from + 1 + COPY_BYTES);
      copies.set(c.id, copy);
      ids.push(`${c.id}\n`);
      data.push(copy);
    });
    appendFileSync(at(CACHE, 'copies.bin'), Buffer.concat(data));
    appendFileSync(at(CACHE, 'ids.txt'), ids.join(''));
    if (++done % 100 === 0) console.log(`[build-looks] ${done * BATCH} of ${cards.length} scans`);
    if (done === batches.length) finish();
  });
}

/**
 * The Asian sets that are a Japanese set under its own code: { 'S5I' → 'single-strike-master' }.
 * Left out when two Japanese sets have the code.
 */
function sameSets() {
  const byCode = new Map();
  for (const s of readJson('data', 'jp-cat', 'sets.json').sets)
    if (s.limitless) byCode.set(s.limitless.toUpperCase(), byCode.has(s.limitless.toUpperCase()) ? null : s.key);
  const ids = ASIAN.flatMap(code => shardRows(`data/cat/${code}`).map(r => r[0]));
  return Object.fromEntries(
    [...new Set(ids)].sort().flatMap(id => (byCode.get(id.toUpperCase()) ? [[id, byCode.get(id.toUpperCase())]] : [])),
  );
}

// ── What to compare ───────────────────────────────────────────────────────────
const unpack = packed =>
  Object.entries(packed).flatMap(([set, numbers]) => numbers.split(' ').map(n => (set.startsWith('JP_') ? `${set}_${n}` : `${set}-${n}`)));

const cards = candidates();
const seen = new Set(!all && existsSync(SEEN) ? unpack(readJson('tools', 'looks-seen.json')) : []);
const byPool = new Map();
for (const c of cards) for (const p of c.pools) (byPool.get(p) || byPool.set(p, []).get(p)).push(c);

const copies = keptCopies();
const has = c => copies.has(c.id);

// The new cards first. One without a scan yet stays new, and is asked for again next time.
const fresh = cards.filter(c => !seen.has(c.id));
const newOnes = fresh.filter(c => !has(c)).slice(0, all ? Infinity : MOST);
console.log(`[build-looks] ${cards.length} cards, ${fresh.length} to compare, ${newOnes.length} scans of them to read`);
await readCopies(newOnes, copies);

// Then the older cards of their Pokémon, as far as a run goes.
const wanted = new Set(),
  taken = [];
for (const pool of byPool.values()) {
  if (!pool.some(c => !seen.has(c.id) && has(c))) continue;
  const more = pool.filter(c => seen.has(c.id) && !has(c) && !wanted.has(c));
  if (wanted.size && wanted.size + more.length > MOST) continue;
  more.forEach(c => wanted.add(c));
  taken.push(pool);
}
await readCopies([...wanted], copies);

const pairs = [],
  compared = new Set(),
  notYet = new Set();
for (const pool of taken) {
  const known = pool.filter(has),
    older = pool.filter(c => seen.has(c.id));
  // Too few of the older cards came: compared with the rest, a new card would miss its likes.
  const enough = older.filter(has).length >= older.length * MIN_OLDER;
  if (enough) pairs.push(...samePairs(known.map(c => ({ id: c.id, copy: copies.get(c.id), isNew: !seen.has(c.id) }))));
  for (const c of known) (enough ? compared : notYet).add(c.id);
}
for (const id of compared) if (!notYet.has(id)) seen.add(id);

const before = existsSync(OUT) ? readJson('data', 'looks.json') : null;
const listed = new Set(cards.map(c => c.id));
if (before && !all) {
  const byLook = new Map();
  for (const [id, look] of readLooks(before)) if (listed.has(id)) (byLook.get(look) || byLook.set(look, []).get(look)).push(id);
  for (const [first, ...rest] of byLook.values()) for (const id of rest) pairs.push([first, id]);
}
const groups = groupsOf(pairs);
const body = { schemaVersion: 1, builtAt: null, source: 'compared', codes: sameSets(), looks: packLooks(groups) };
const onCards = groups.reduce((n, g) => n + g.length, 0);
if (before && onCards < readLooks(before).size * 0.9) {
  console.error(`[build-looks] only ${onCards} cards, from ${readLooks(before).size}; the committed files stay`);
  process.exit(1);
}
const text = JSON.stringify(stampBuiltAt(body, before, new Date().toISOString()));
writeFileSync(OUT, text);
writeFileSync(SEEN, JSON.stringify(packIds([...seen].filter(id => listed.has(id)))));
const kb = n => `${(n / 1024).toFixed(0)} KB`;
console.log(
  `[build-looks] ${compared.size} cards compared; ${groups.length} pictures on ${onCards} cards, ` +
    `most on one: ${Math.max(0, ...groups.map(g => g.length))}, ${kb(text.length)} (${kb(gzipSync(text).length)} gzipped)`,
);
