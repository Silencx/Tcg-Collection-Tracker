// =============================================================================
// images.js — pure image-URL builders. No DOM, no fetch, no state.
//
// The TCGdex asset CDN serves card art for EN and the other TCGdex languages, plus set
// symbols; the Limitless CDN (/tpc/) serves Japanese scans. The pokemontcg.io → TCGdex
// id mappers live here too: api/id-migration.js still needs them to upgrade checklist
// ids from old backups and old localStorage.
// =============================================================================

// pokemontcg.io setId → TCGdex CDN setId (SV and ME series need zero-padding).
export function ptcgioToTcgdexSetId(setId) {
  const svM = setId.match(/^sv(\d+)(.*)/);
  if (svM) return `sv${svM[1].padStart(2, '0')}${svM[2]}`;
  const meM = setId.match(/^me(\d+)(.*)/);
  if (meM) return `me${meM[1].padStart(2, '0')}${meM[2]}`;
  return setId; // bw4, swsh11, xy9, etc. — already match
}

// pokemontcg.io card number → TCGdex localId: three digits from Brilliant Stars (swsh9)
// on. Sword & Shield 1 to 8 are NOT padded ("swsh7-5"); ids an older version did pad
// ("swsh7-005") are turned back here. Changes no id in data/cat (tests/migration.test.mjs).
export function ptcgioToTcgdexLocalId(num, setId) {
  if (!/^\d+$/.test(num)) return num; // XY23, TG05 — use as-is
  if (/^swsh[1-8]$/.test(setId)) return String(Number(num));
  return /^(swsh|sv|me)\d/.test(setId) ? num.padStart(3, '0') : num;
}

// JP scans via Limitless TPC CDN. URL form: /tpc/{CODE}/{CODE}_{num}_R_JP_SM.png
export function limitlessJpUrl(code, jpnum) {
  if (!code || !jpnum) return null;
  const num = parseInt(jpnum.split('/')[0], 10);
  if (isNaN(num)) return null;
  return `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${code}/${code}_${num}_R_JP_SM.png`;
}

// ── TCGdex asset CDN builders (card images + set symbols) ─────────────────────

/**
 * The CDN path segment for a set's assets — its TCGdex SERIES, not a slice of its id.
 *
 * LOAD-BEARING, and the fix for a long-standing wrong-URL bug. The old rule was
 * `setId.replace(/\d.*$/,'')`, which happens to work for sv05→sv and base1→base and is
 * WRONG for a large minority of sets. Measured against the art URLs TCGdex actually
 * serves: wrong for 48 of the 179 sets in data/sets.json that carry one, including
 *
 *     swshp → guessed "swshp", served under "swsh"   (SWSH Black Star Promos)
 *     cel25 → guessed "cel",   served under "swsh"   (Celebrations)
 *     A1    → guessed "A",     served under "tcgp"   (TCG Pocket)
 *     dpp   → guessed "dpp",   served under "dp"
 *     np    → guessed "np",    served under "pop"
 *     tk-*  → guessed the whole id, served under "tk" (all 20 Trainer Kits)
 *
 * and yielding the EMPTY STRING for 2021swsh, which built
 * `assets.tcgdex.net/en//2021swsh/…`. Verified live: /en/A/A1/001/low.webp is a 404,
 * /en/tcgp/A1/001/low.webp is a 200.
 *
 * `setSeries` is data/sets.json's build-time map, derived from TCGdex's own /series
 * endpoints. The guess survives only as a fallback for callers that have no map yet.
 *
 * @param {string} setId
 * @param {Object<string,string>|null} [setSeries] sets.json's setSeries map
 */
export function tcgdexSerieSegment(setId, setSeries = null) {
  const known = setSeries && setSeries[setId];
  if (known) return known;
  const guess = String(setId).replace(/\d.*$/, '');
  // Never '' — that is what produced the double-slash URLs for the McDonald's sets and
  // every other id that starts with a digit.
  return guess || String(setId);
}

/** Set symbol (language-neutral). js/ui/symbol-fallback.js retries it per language. */
export function tcgdexSymbolUrl(series, setId) {
  return `https://assets.tcgdex.net/univ/${series}/${setId}/symbol.webp`;
}

/**
 * Language folders that also hold set symbols, in the order they are tried once the
 * /univ/ copy fails to load.
 *
 * Measured 2026-10-30, while every /univ/ URL answered HTTP 400 `InvalidBucketName`:
 * /en/ serves 125 of the 169 symbols in data/sets.json, /fr/ then /de/ add the other 30
 * (byte-identical files), es/it/pt/ja add none. 14 sets have no symbol in any folder.
 */
export const TCGDEX_SYMBOL_FALLBACK_LANGS = ['en', 'fr', 'de'];

/**
 * The URL to try after a TCGdex set symbol failed to load: /univ/ → /en/ → /fr/ → /de/.
 * null when the chain is exhausted or `url` is not a TCGdex symbol at all.
 */
export function nextTcgdexSymbolUrl(url) {
  const m = /^https:\/\/assets\.tcgdex\.net\/([^/]+)\/([^?#]+\/symbol\.webp)$/.exec(String(url));
  if (!m) return null;
  const chain = ['univ', ...TCGDEX_SYMBOL_FALLBACK_LANGS];
  const i = chain.indexOf(m[1]);
  if (i < 0 || i === chain.length - 1) return null;
  return `https://assets.tcgdex.net/${chain[i + 1]}/${m[2]}`;
}
/** Asset base URL (no extension) — the renderer/provider append /low.webp etc. */
export function tcgdexAssetBase(lang, series, setId, localId) {
  return `https://assets.tcgdex.net/${lang}/${series}/${setId}/${localId}`;
}
