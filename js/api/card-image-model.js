// =============================================================================
// card-image-model.js — which TCGdex scan URL a card gets. No DOM, no fetch, no state.
//
// Two rules, both measured on 2026-11-25:
//
// 1. The asset CDN's folder for a language is TCGdex's API code, not the LANGUAGES
//    `code`. The two differ for one language: Traditional Chinese is `zh-Hant` in this
//    app (data maps, the picker, sets.json keys) and `zh-tw` on TCGdex.
//    /zh-tw/SV/SV1S/001/low.webp is a 200; /zh-Hant/SV/SV1S/001/low.webp is a 404. TW
//    URLs built from `code` are why the app showed no TW scans at all.
//
// 2. In a set listing (/v2/{lang}/sets/{id}), a card has an `image` base exactly when
//    the CDN holds its scan. Probed across en, de, fr, es, it, pt, zh-tw, th and id:
//    109 of 109 listed scans were 200s, 48 of 48 unlisted cards were 404s. TCGdex lists
//    a scan for about a third of its TW, TH and ID cards (2,146 of 7,436 zh-tw, 1,224
//    of 2,921 th, 1,152 of 2,788 id), so single-set mode asks the listing instead of
//    requesting every card and collecting the 404s.
//
// 3. A card with no scan of its own can show another language's: the English one for the
//    European languages, the Japanese one for the Asian. The same id is the same card
//    there (measured 2026-12-22 by comparing Pokémon names over every shared id: the few
//    differences are nearly all wording). The exception is Asian promo sets, which number
//    their cards per language: 73 of 74 Traditional Chinese SV-P cards compared are not
//    the Japanese card of that number, so those never get a stand-in.
//
// 4. Some English cards TCGdex has no scan for have one in img/en/ (tools/en-images.mjs).
//    It comes after TCGdex's own, so a scan TCGdex adds later wins, and it stands in for
//    the European languages as the English scan of rule 3 does.
//
// 5. No source has scans of the English Trading Card Game Classic. Its Pokémon have the same
//    numbers in the Japanese one, whose scans we host, so those stand in ("JP art"). Trainers
//    are numbered another way there.
//
// Master sets and My binder know European cards only by their EN id, so they build the
// URL from a template (rule 1) and leave misses to the negative cache in img-cache.js.
// Asian cards have their own ids there too, and follow rule 2 (asian-source.asianArt).
// =============================================================================

import { LANGUAGES } from '../config.js';
import { tcgdexAssetBase } from './images.js';

/**
 * The TCGdex asset-CDN folder for one of the app's languages.
 * @param {string} code a LANGUAGES `code` ('en', 'zh-Hant', …)
 * @param {Array<{code:string, apiCode?:string}>} [languages] LANGUAGES, injectable for tests
 * @returns {string|null} null for a language TCGdex has no art for (KR, SC, unknown)
 */
export function tcgdexCdnLang(code, languages = LANGUAGES) {
  const def = languages.find(l => l.code === code);
  return def ? def.apiCode || def.code : null;
}

/**
 * Templated asset base (no extension) for a card known only by its set id and number,
 * in one of the app's languages. null when the language has no TCGdex art.
 * @param {string} code a LANGUAGES `code`
 */
export function tcgdexCardBase(code, series, setId, localId) {
  const folder = tcgdexCdnLang(code);
  return folder ? tcgdexAssetBase(folder, series, setId, localId) : null;
}

const STAND_IN = { de: 'en', fr: 'en', es: 'en', it: 'en', pt: 'en', 'zh-Hant': 'ja', th: 'ja', id: 'ja', ko: 'ja', 'zh-Hans': 'ja' };

/**
 * Asset base of the same card's scan in the language that stands in for `code` (rule 3),
 * or null when none does. Built from the set and number, so it can be a 404.
 *
 * Only for a card known by its own language's id. An Asian tile that was ticked on an
 * English card carries its EN id, which no Japanese card has: those pass `enId`.
 * @param {string} code a LANGUAGES `code`
 * @param {{enId?:boolean}} [opts]
 */
export function standInBase(code, series, setId, localId, { enId = false } = {}) {
  const folder = STAND_IN[code];
  if (!folder || !series || !setId || !localId) return null;
  if (folder === 'ja' && (enId || /-P$/.test(setId))) return null;
  return tcgdexAssetBase(folder, series, setId, localId);
}

/** Manifest entry name of an English card's hosted scan (rule 4), safe as a file name: "?" is "_3f". */
export function enImageKey(setId, localId) {
  let n = String(localId);
  try {
    n = decodeURIComponent(n);
  } catch {
    /* a bare "%" stays as it is */
  }
  return `en/${setId}/${n.replace(/[^A-Za-z0-9.-]/g, c => `_${c.codePointAt(0).toString(16)}`)}`;
}

const CLASSIC = { clv: 'venusaur', clc: 'charizard', clb: 'blastoise' };
const CLASSIC_POKEMON = 17; // numbers 1 to 17; then Trainers, and Energy from 32

/** Rule 5: the Japanese scan that stands in for an English Classic card, or null. */
function classicKey(setId, localId) {
  const deck = Object.hasOwn(CLASSIC, setId) && CLASSIC[setId],
    n = Number(localId);
  return deck && n >= 1 && n <= CLASSIC_POKEMON ? `jp/pokemon-tcg-classic-${deck}/${n}` : null;
}

/**
 * The hosted scan a card in `code` may show, as its name in the manifest, or null: an English
 * card its own, a card of a language English stands in for that one when `standIn` is on.
 * Whether we have the scan is for the manifest to say (local-images.localImage).
 */
export function hostedEnKey(code, setId, localId, standIn) {
  if (!setId || !localId || !(code === 'en' || (standIn && STAND_IN[code] === 'en'))) return null;
  return (code === 'en' && standIn && classicKey(setId, localId)) || enImageKey(setId, localId);
}

/**
 * "EN art" when `url` is a TCGdex scan, or a hosted English one, of another language than
 * the card's, else null.
 * Read from the address that loaded, so no caller has to track which candidate won.
 * @param {string} badge the card's language badge ('DE')
 */
export function artLabel(url, badge, languages = LANGUAGES) {
  const at = typeof url === 'string' ? url : '';
  const folder = /^https:\/\/assets\.tcgdex\.net\/([^/]+)\//.exec(at)?.[1] || { en: 'en', jp: 'ja' }[/\/img\/(en|jp)\//.exec(at)?.[1]];
  const own = languages.find(l => l.badge === badge);
  if (!folder || !own || folder === tcgdexCdnLang(own.code, languages)) return null;
  const from = folder === 'ja' ? 'JP' : languages.find(l => tcgdexCdnLang(l.code, languages) === folder)?.badge;
  return from ? `${from} art` : null;
}

/**
 * Image candidates for a card saved in the TMS cache, best first. `standIn` is another
 * language's asset base for it (standInBase), tried last. A Japanese card
 * (`imgKey`) falls back to our hosted scan. Its Limitless URL comes first in both lists,
 * as in the Master Set: Limitless serves one size, and print tries `hi` before `lo`, so
 * a hosted scan alone in `hi` would replace it.
 * @param {{imgSrc?:string|null, hiSrc?:string|null, imgKey?:string}} card
 * @param {(key:string, size:'low'|'high') => string|null} hosted local-images.localImage
 * @param {string|null} [standIn]
 * @param {string|null} [enKey]  hostedEnKey() of the card: tried after both
 * @returns {{lo:(string|null)[], hi:(string|null)[]}} for img-cache.imgMeta
 */
export function savedCardSources(card, hosted, standIn = null, enKey = null) {
  const { imgSrc = null, hiSrc = null, imgKey } = card;
  if (!imgKey) {
    return {
      lo: [imgSrc, ...(standIn ? [`${standIn}/low.webp`] : []), enKey && hosted(enKey, 'low')].filter(Boolean),
      hi: [hiSrc, ...(standIn ? [`${standIn}/high.webp`] : []), enKey && hosted(enKey, 'high')].filter(Boolean),
    };
  }
  return { lo: [imgSrc, hosted(imgKey, 'low')], hi: [hiSrc || imgSrc, hosted(imgKey, 'high')] };
}

// A quality file on the end of a base ("…/001/low.webp"). TCGdex sends bare bases, but
// symbols already taught providers/tcgdex.js that some deployments add an extension.
const QUALITY_FILE_RE = /\/(?:low|high)\.(?:webp|png|jpe?g)$/i;

/**
 * The scan base a set listing gave a card, or null when it gave none — which means the
 * CDN has no scan for it (rule 2), so nothing should be requested.
 * @param {unknown} image the listing's `image` field
 * @returns {string|null}
 */
export function listedImageBase(image) {
  if (typeof image !== 'string') return null;
  const base = image.trim().replace(QUALITY_FILE_RE, '').replace(/\/+$/, '');
  return /^https:\/\/[^\s/]+\/\S+$/.test(base) ? base : null;
}

/**
 * Is `url` a TCGdex asset filed under an app language code that the CDN does not use?
 * Before rule 1, every TW image URL was built under /zh-Hant/, and the TMS popup keeps
 * its card lists (URLs included) in localStorage. A cached list holding one of these is
 * rebuilt.
 * @param {unknown} url
 * @param {Array<{code:string, apiCode?:string}>} [languages] LANGUAGES, injectable for tests
 */
export function isMisfiledCdnUrl(url, languages = LANGUAGES) {
  const m = /^https:\/\/assets\.tcgdex\.net\/([^/]+)\//.exec(typeof url === 'string' ? url : '');
  if (!m) return false;
  return languages.some(l => l.apiCode && l.apiCode !== l.code && l.code === m[1]);
}
