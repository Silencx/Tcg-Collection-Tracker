// =============================================================================
// api/search.js — the card lists search looks in, loaded when search is first opened.
//
// Files of our own only (data/search/, data/sets.json, data/overrides.json), and only for
// the languages asked for. Master sets and My binder read their Asian cards here too
// (asian-source.js). A list that cannot be loaded rejects, so that search never says
// "no such card" while it has not looked.
// =============================================================================

import { LANGUAGES } from '../config.js';
import { jsonFiles } from './json-files.js';
import { jpSetList } from './jp-source.js';
import { loadOverrides } from './overrides.js';
import { getSetMeta } from './providers/snapshot.js';
import { hasOwnSets } from './printed-model.js';
import { dexByName } from './router.js';
import { WESTERN, japaneseList, mirrorList, ownList, readSearchFile, withOverrides } from './search-model.js';

const load = jsonFiles(new URL('../../data/search/', import.meta.url));
const made = new Map(); // what was asked → its list; a few choices of languages at most

async function searchFile(code) {
  const [json, overrides] = await Promise.all([load(`${code}.json`), loadOverrides()]);
  const file = readSearchFile(json);
  if (!file) throw new Error(`data/search/${code}.json could not be loaded`);
  return withOverrides(file, overrides, code);
}

async function japanese() {
  const [file, sets] = await Promise.all([searchFile('ja'), jpSetList()]);
  if (!sets.length) throw new Error('the Japanese sets could not be loaded');
  return japaneseList(file, sets);
}

async function mirrored(langs) {
  const local = langs.filter(l => l.code !== 'en' && WESTERN.includes(l.code));
  const [meta, english, ...own] = await Promise.all([getSetMeta([]), searchFile('en'), ...local.map(l => searchFile(l.code))]);
  return mirrorList(english, langs, new Map(local.map((l, i) => [l.code, own[i]])), meta);
}

async function own(lang) {
  const withEnglish = lang.code !== 'en' && WESTERN.includes(lang.code);
  const [meta, file, english, dex] = await Promise.all([
    getSetMeta([]),
    searchFile(lang.code),
    withEnglish ? searchFile('en') : null,
    hasOwnSets(lang.code) ? dexByName() : null,
  ]);
  return ownList(file, lang, meta, english, dex);
}

/**
 * The cards of some languages as one collection has them.
 * @param {boolean} inSets true: by each language's own sets (Sets). false: by the English
 *   card, and the Japanese and other Asian ones by their own (Master sets and My binder).
 *   There a list copied from Japanese is left out: it is no proof that a card came out
 * @param {string[]} badges
 * @returns {Promise<object[]>} for search-model.searchCards
 */
export function searchList(inSets, badges) {
  const asked = `${inSets} ${badges.join()}`;
  if (!made.has(asked)) {
    const langs = LANGUAGES.filter(l => badges.includes(l.badge));
    const asian = langs.filter(l => hasOwnSets(l.code)),
      western = langs.filter(l => !hasOwnSets(l.code));
    const parts = inSets
      ? langs.map(own)
      : [
          western.length ? mirrored(western) : [],
          badges.includes('JP') ? japanese() : [],
          ...asian.map(l => own(l).then(cards => cards.filter(c => !c.via))),
        ];
    const list = Promise.all(parts).then(all => all.flat());
    list.catch(() => made.delete(asked)); // asked again next time
    made.set(asked, list);
  }
  return made.get(asked);
}
