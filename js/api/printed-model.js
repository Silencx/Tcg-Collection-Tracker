// =============================================================================
// api/printed-model.js — was an English-numbered card printed in another language? DOM-free.
//
// Master sets and My binder go by the English card list and show each card once per
// language. Not every set came out in every language: Sandstorm has no Spanish cards, and no
// Korean, Chinese, Thai or Indonesian set is an English one (api/asian-source.js has those). So a card is shown in a
// language only when that language has its set.
// =============================================================================

/** The languages whose sets have the same ids and numbers as the English ones. */
export const WESTERN = ['en', 'de', 'fr', 'es', 'it', 'pt'];

/** Does this language have sets of its own instead (api/asian-source.js)? */
export const hasOwnSets = code => !WESTERN.includes(code);

/**
 * Cards TCGdex lists in a language without naming their set there: set id → which numbers.
 * The French Arceus cards came out in Supreme Victors, the only nine of that set
 * (https://www.pokepedia.fr/Platinum_Arceus).
 */
const ANY = /./;
const ALSO_PRINTED = {
  de: {
    ...Object.fromEntries(['pop1', 'pop2', 'pop3', 'pop4', 'pop6', 'pop7', 'pop8', 'pop9'].map(id => [id, ANY])),
    'tk-ex-latia': ANY,
    'tk-ex-latio': ANY,
  },
  fr: { pl4: /^AR\d$/ },
};

/**
 * @param {string} code a LANGUAGES code
 * @param {string} setId the English card's set
 * @param {string} localId its number
 * @param {Record<string, Record<string, string>>} [names] each language's sets, as in
 *   data/sets.json. A language it has no sets of could not be checked: its cards are shown
 *   when it shares the English numbers, and not otherwise.
 */
export function printedIn(code, setId, localId, names) {
  if (code === 'en') return true;
  const sets = names?.[code];
  if (!sets || !Object.keys(sets).length) return WESTERN.includes(code);
  return Object.hasOwn(sets, setId) || !!ALSO_PRINTED[code]?.[setId]?.test(localId);
}
