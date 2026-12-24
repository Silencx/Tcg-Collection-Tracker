// =============================================================================
// tools/lib/print-sources.mjs — the two answers the print tools compare: TCGplayer's
// catalogue as tools/tcgcsv-probe.mjs cached it, and TCGdex's print data for every
// English card. Reads and fills tools/.cache/ (gitignored).
// =============================================================================

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// TCGCSV asks for a User-Agent of the tool's own (its usage guidelines), as the probe sends.
const USER_AGENT = process.env.TCGCSV_USER_AGENT || 'CardCoverageProbe/0.1';
const PAUSE_MS = 150;
const GQL = 'https://api.tcgdex.net/v2/graphql';
const GQL_QUERY =
  'query($f:CardsFilters,$p:Int!,$k:Int){ cards(filters:$f, pagination:{page:$p,itemsPerPage:$k}){ ' +
  'id localId name suffix rarity category trainerType set{id} ' +
  'variants{normal reverse holo firstEdition wPromo} variants_detailed{type subtype stamp size foil} } }';
const GQL_PAGE = 5000;

const readJSON = p => JSON.parse(readFileSync(p, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The newest cached TCGCSV build: its folder, and every group with its products. */
export function cachedTcgplayer(root) {
  const cache = resolve(root, 'tools/.cache/tcgcsv');
  const build = (existsSync(cache) ? readdirSync(cache).sort() : []).at(-1);
  const dir = build && resolve(cache, build);
  const groupsFile = dir && resolve(dir, 'tcgplayer__3__groups.json');
  if (!groupsFile || !existsSync(groupsFile)) throw new Error('no TCGCSV answers cached: run node tools/tcgcsv-probe.mjs first');
  const groups = [];
  for (const g of readJSON(groupsFile).results || []) {
    const file = resolve(dir, `tcgplayer__3__${g.groupId}__products.json`);
    if (!existsSync(file)) throw new Error(`build ${build} has no products cached for a group: rerun node tools/tcgcsv-probe.mjs`);
    groups.push({ id: g.groupId, name: g.name, publishedOn: g.publishedOn, products: readJSON(file).results || [] });
  }
  return { build, dir, groups };
}

/** product id → TCGplayer printings, for the given groups (cached; fetched once per build). */
export async function printingsOf(dir, groups) {
  const out = new Map();
  let requests = 0;
  for (const g of groups) {
    const file = resolve(dir, `tcgplayer__3__${g.id}__prices.json`);
    if (!existsSync(file)) {
      if (requests) await sleep(PAUSE_MS);
      requests++;
      const r = await fetch(`https://tcgcsv.com/tcgplayer/3/${g.id}/prices`, { headers: { 'User-Agent': USER_AGENT } });
      if (r.status === 403 || r.status === 429) throw new Error(`TCGCSV answered ${r.status}: stopping, as its guidelines ask`);
      if (!r.ok) throw new Error(`TCGCSV prices: HTTP ${r.status}`);
      writeFileSync(file, JSON.stringify(await r.json()));
    }
    for (const p of readJSON(file).results || []) {
      if (p?.productId != null && p.subTypeName) out.set(p.productId, [...(out.get(p.productId) || []), p.subTypeName]);
    }
  }
  return { printings: out, requests };
}

/**
 * Every English card with what api/variants.js needs to read its prints (3 to 7 requests).
 * @param {string} [opts.cache]  a file to answer from and to write
 * @param {boolean} [opts.refresh]  ask again although the cache is there
 * @returns {Promise<{fetchedAt:string, cards:object[], requests:number}>}
 */
export async function tcgdexEnglishPrints({ cache = null, refresh = false } = {}) {
  if (cache && !refresh && existsSync(cache)) return { ...readJSON(cache), requests: 0 };
  const cards = [];
  let requests = 0;
  for (const category of ['Pokemon', 'Trainer', 'Energy']) {
    for (let page = 1; ; page++) {
      if (page > 20) throw new Error(`GraphQL ${category}: still paging at ${GQL_PAGE * 20} cards`);
      requests++;
      const r = await fetch(GQL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: GQL_QUERY, variables: { f: { category }, p: page, k: GQL_PAGE } }),
      });
      if (!r.ok) throw new Error(`TCGdex GraphQL: HTTP ${r.status}`);
      const list = (await r.json())?.data?.cards;
      if (!Array.isArray(list)) throw new Error(`TCGdex GraphQL ${category}: no data`);
      cards.push(...list.filter(c => c?.id));
      if (list.length < GQL_PAGE) break;
    }
  }
  if (cards.length < 10000) throw new Error(`TCGdex GraphQL answered for only ${cards.length} cards`);
  const body = { fetchedAt: new Date().toISOString(), cards };
  if (cache) {
    mkdirSync(dirname(cache), { recursive: true });
    writeFileSync(cache, JSON.stringify(body));
  }
  return { ...body, requests };
}
