// =============================================================================
// ui/mirror-model.js — the language tiles an English card gets in Master Set and TMS,
// and the message about the languages that have none there. No DOM.
//
// Master Set and TMS are built from the English card list: a card gets one tile per language
// it was printed in (api/printed-model.js), `{badge}_{English card id}`. A tile ticked before
// that was checked stays, whatever the language. No Asian set is an English one, so those
// old ticks are all an Asian language has on this list; its real cards come from its own
// sets (api/asian-source.js). For the `mirror:'placeholder'` ones (Korean, Simplified
// Chinese) TCGdex has no scans at all, so an old tile there requests nothing.
// =============================================================================

import { hasOwnSets, printedIn } from '../api/printed-model.js';
import { LANGUAGES } from '../config.js';
import { isDigitalOnly } from './setmode-model.js';

/**
 * The id of `lang`'s tile on an English card (`KR_sv04-001`). Saved ticks are keyed on
 * it, so it never changes.
 * @param {{badge:string}} lang a LANGUAGES entry
 * @param {string} enCardId the English card's TCGdex id
 */
export const mirrorTileId = (lang, enCardId) => `${lang.badge}_${enCardId}`;

/** Does a card get a tile in `lang`: was it printed, or is it ticked already? */
export const hasTile = (lang, setId, localId, names, ticked) =>
  printedIn(lang.code, setId, localId, names) || ticked.has(mirrorTileId(lang, `${setId}-${localId}`));

/** The languages whose cards come from sets of their own: none of those is an English one. */
export const ownSetLangs = (languages = LANGUAGES) => languages.filter(l => hasOwnSets(l.code));

/**
 * Where a listed card belongs, or null. Read from its image base, "https://assets.tcgdex.net/
 * en/{series}/{setId}/{localId}", rather than sliced from the id: it is the path TCGdex
 * serves, and the slicing guess is wrong for a large minority of sets (tcgdexSerieSegment).
 * @param {{image?:string}} card router.getCards' shape
 */
export function cardPlace(card) {
  const [series, setId, localId = ''] = String(card?.image || '')
    .replace(/^https?:\/\/assets\.tcgdex\.net\/[^/]+\//, '')
    .split('/')
    .filter(Boolean);
  return setId ? { series, setId, localId } : null;
}

/**
 * What Master set asks of you in each set: the tiles of the tracked Pokémon in the languages
 * shown, and how many are ticked. The numbers of its side panel, for a page that has not
 * drawn it. Without Japanese and the other Asian languages, whose sets are not these.
 * @param {Array<{image?:string}>} cards the tracked Pokémon's cards
 * @param {Set<string>} langs the badges shown
 * @param {Set<string>} ids Master set's ticks
 * @param {object} [names] each language's sets (printedIn's)
 * @returns {Map<string, {owned:number, total:number}>} by set id
 */
export function setGoals(cards, langs, ids, names) {
  const shown = LANGUAGES.filter(l => langs.has(l.badge));
  const goals = new Map();
  if (!shown.length) return goals;
  for (const card of cards || []) {
    const place = cardPlace(card);
    if (!place) continue;
    for (const lang of shown) {
      if (!hasTile(lang, place.setId, place.localId, names, ids)) continue;
      const goal = goals.get(place.setId) || goals.set(place.setId, { owned: 0, total: 0 }).get(place.setId);
      goal.total++;
      if (ids.has(mirrorTileId(lang, `${place.setId}-${place.localId}`))) goal.owned++;
    }
  }
  return goals;
}

/**
 * LANGUAGES split by how their tile on an English card is drawn, each in LANGUAGES
 * order: `art` builds a TCGdex scan URL, `placeholder` requests no image.
 * @param {Array<{mirror?:string}>} [languages] LANGUAGES, injectable for tests
 */
export function mirrorLangs(languages = LANGUAGES) {
  return { art: languages.filter(l => l.mirror !== 'placeholder'), placeholder: languages.filter(l => l.mirror === 'placeholder') };
}

/**
 * How many of a language's physical sets TCGdex has a card list for, from
 * data/sets.json.
 * @param {object} meta data/sets.json (snapshot.getSetMeta's shape)
 * @param {string} code a LANGUAGES code
 * @returns {{sets:number, withCards:number}|null} null when the file lists no set in
 *   that language
 */
export function cardListShare(meta, code) {
  const setSeries = meta?.setSeries || {};
  const ids = Object.keys(meta?.names?.[code] || {}).filter(id => !isDigitalOnly(id, setSeries));
  if (!ids.length) return null;
  const none = new Set(meta?.lang?.[code]?.noCards || []);
  return { sets: ids.length, withCards: ids.filter(id => !none.has(id)).length };
}

/**
 * The message for one of ownSetLangs, as HTML (labels and links are ours,
 * from config.js).
 * @param {{badge:string, label:string, sources?:Array<{name:string,url:string}>}} lang
 * @param {{sets:number, withCards:number}|null} share cardListShare's answer; null
 *   without data/sets.json
 */
export function mirrorNotice(lang, share) {
  const links = (lang.sources || [])
    .map(s => `<a href="${s.url}" target="_blank" rel="noopener" style="color:inherit;font-weight:bold">${s.name}</a>`)
    .join(' · ');
  // "Simplified Chinese (CN)" is "Simplified Chinese" inside a sentence.
  const name = lang.label.replace(/\s*\([^)]*\)\s*$/, '');
  const lists = share
    ? `TCGdex has card lists for ${share.withCards} of ${share.sets} ${name} sets so far.`
    : `TCGdex has card lists for only a part of the ${name} sets.`;
  return (
    `<strong>${lang.label} (${lang.badge})</strong>: ${lists} ` +
    `Master sets and My binder show the cards on those lists, so some can be missing. Cards you ticked before stay.` +
    (links ? ` Fuller card lists: ${links}` : '')
  );
}
