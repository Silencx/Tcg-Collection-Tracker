// =============================================================================
// api/set-list-model.js — a TCGdex /{lang}/sets answer with its known slips taken out.
// No DOM, no fetch. Used by tcgdex.getSetMeta (the weekly build and the live refresh)
// and by tools/build-catalog.mjs, so data/sets.json and data/cat/ agree on which sets a
// language has.
//
// Simplified Chinese (zh-cn), checked 2026-11-27, 57 entries:
//   · the 7 with cards (SV7a, SV7, SV8, SV8a, SV9, SV9a, SV10) are copies of the
//     Traditional Chinese sets: the same id and the same name, in Traditional
//     characters. Those cards are Traditional Chinese cards, already listed as TW;
//   · CSV1C is listed twice (127 cards, and a 9-card gem pack);
//   · eight CSM sets also appear under a lowercase id (csm1a next to CSM1aC). Neither
//     has cards. The ones kept are the codes printed on the products (CSM1aC), which is
//     also how Cardmarket files them; the lowercase entries' names, dates and counts
//     look like the right ones for some of them, which is TCGdex's to fix.
// The real Simplified Chinese sets are the CS…C, CSM…C and CSV…C ids.
//
// Traditional Chinese, Thai, Indonesian and Korean, checked 2026-12-23: each lists 15 of
// those Simplified Chinese sets too (CS1a, CS4Da, CSA…), all under the name of Triplet
// Beat, with 101 cards, the same date and no card list. No set of these four languages has
// an id that starts with CS, so those are left out.
// The same four give S11 (Lost Abyss) Triplet Beat's name as well. SET_NAMES has its name
// from the official card searches (asia.pokemon-card.com, pokemoncard.co.kr).
//
// SET_NAMES also separates the other sets that shared a name, checked 2026-12-24:
//   · Traditional Chinese: SVF, SVHM and SP5 had another product's name, and SVHK had
//     SVHM's. Names from the official card search;
//   · Simplified Chinese: CS1aC had CSM1aC's name. Name from pokemon.cn;
//   · Spanish: two Trainer Kits had the Pikachu Libre kit's name. Named after their own
//     deck, as TCGdex names the other Spanish kits;
//   · Indonesian: both promo lists are officially just "Kartu Promo", so the series is
//     added, as in TCGdex's Thai names.
// =============================================================================

/**
 * Which TCGdex languages need cleaning, by API code. `copyOf`: the language whose sets
 * this one has copies of. `twins`: lowercase twins of `…C` ids are listed. `foreign`: the
 * ids of another language's sets.
 */
const MAINLAND = Object.freeze({ foreign: /^CS/ });
export const SET_LIST_QUIRKS = Object.freeze({
  'zh-cn': Object.freeze({ copyOf: 'zh-tw', twins: true }),
  'zh-tw': MAINLAND,
  th: MAINLAND,
  id: MAINLAND,
  ko: MAINLAND,
});

/** Right names for sets TCGdex lists under another set's: API code → set id → `wrong`, the
 *  name to replace, and `name`. Any other name is TCGdex's own correction and stays. */
export const SET_NAMES = Object.freeze({
  'zh-tw': {
    S11: { wrong: '三連音爆', name: '迷途深淵' },
    SVF: { wrong: '黯焰支配者', name: '牌組構築BOX 黯焰支配者' },
    SVHK: { wrong: '未來密勒頓ex', name: '古代故勒頓ex' },
    SVHM: { wrong: '閃色寶藏ex', name: '未來密勒頓ex' },
    SP5: { wrong: '強大', name: '超夢V-UNION' },
  },
  'zh-cn': { CS1aC: { wrong: '横空出世 赫', name: '极巨争锋 雷' } },
  th: { S11: { wrong: 'ทริปเปิลบีต', name: 'ลอสต์เวิลด์' } },
  id: {
    S11: { wrong: 'Hantaman Triplet', name: 'Neraka Sirna' },
    'S-P': { wrong: 'Kartu Promo', name: 'Kartu Promo Pedang & Perisai' },
    'SV-P': { wrong: 'Kartu Promo', name: 'Kartu Promo Scarlet & Violet' },
  },
  ko: { S11: { wrong: '트리플렛비트', name: '로스트어비스' } },
  es: {
    'tk-bw-z': { wrong: 'Kit de Entrenador XY (Pikachu Enmascarada)', name: 'Kit de Entrenador BW (Zoroark)' },
    'tk-xy-sy': { wrong: 'Kit de Entrenador XY (Pikachu Enmascarada)', name: 'Kit de Entrenador XY (Sylveon)' },
  },
});

const total = s => Number(s?.cardCount?.total) || 0;
const nameOf = s => String(s?.name ?? '').trim();

/** A TCGdex set's name in language `apiCode`, with SET_NAMES applied; '' when it has none. */
export function setNameFor(apiCode, set) {
  const fix = SET_NAMES[apiCode]?.[set?.id];
  return fix && fix.wrong === nameOf(set) ? fix.name : set?.name || '';
}

/** A set list with the names of SET_NAMES; the list itself when the language has none. */
function withNames(apiCode, sets) {
  const fixes = SET_NAMES[apiCode];
  return fixes ? sets.map(s => (fixes[s?.id] ? { ...s, name: setNameFor(apiCode, s) } : s)) : sets;
}

/**
 * One TCGdex set list, cleaned.
 * @param {unknown} sets a /{lang}/sets answer
 * @param {object} [opts]
 * @param {Array|null} [opts.copyOf] the /sets answer of the language this one copies
 *   sets from: a set listed there with the same id and name is left out
 * @param {boolean} [opts.twins] leave out an all-lowercase id `x` when `xC` (any case)
 *   is also listed: csm1a of CSM1aC
 * @param {RegExp|null} [opts.foreign] leave out the ids that match
 * @returns {{sets:Array, copies:string[], twins:string[], repeats:string[], foreign:string[]}} the sets
 *   kept, in TCGdex's order, and the ids left out for each reason
 */
export function cleanSetList(sets, { copyOf = null, twins = false, foreign = null } = {}) {
  const list = (Array.isArray(sets) ? sets : []).filter(s => s && typeof s.id === 'string' && s.id);

  // One entry per id: the one with more cards (first listed on a tie), in the place
  // the id was first listed.
  const byId = new Map();
  const repeats = [];
  for (const s of list) {
    const had = byId.get(s.id);
    if (!had) {
      byId.set(s.id, s);
      continue;
    }
    repeats.push(s.id);
    if (total(s) > total(had)) byId.set(s.id, s);
  }

  const other = new Map((Array.isArray(copyOf) ? copyOf : []).filter(s => s && typeof s.id === 'string').map(s => [s.id, nameOf(s)]));
  const lower = new Set([...byId.keys()].map(id => id.toLowerCase()));
  const copies = [],
    twinIds = [],
    foreignIds = [],
    kept = [];
  for (const s of byId.values()) {
    if (foreign?.test(s.id)) {
      foreignIds.push(s.id);
      continue;
    }
    if (other.has(s.id) && other.get(s.id) === nameOf(s)) {
      copies.push(s.id);
      continue;
    }
    if (twins && s.id === s.id.toLowerCase() && lower.has(`${s.id}c`)) {
      twinIds.push(s.id);
      continue;
    }
    kept.push(s);
  }
  return { sets: kept, copies, twins: twinIds, repeats, foreign: foreignIds };
}

/**
 * A language's set list as the app uses it: cleaned when SET_LIST_QUIRKS names it, and
 * with the names of SET_NAMES. A language in neither gets TCGdex's list as sent.
 * @param {string} apiCode TCGdex language code
 * @param {(apiCode:string) => (Array|null)} listOf the /sets answer of a TCGdex
 *   language, null when it is not there (its request failed)
 * @returns {{sets:Array, copies:string[], twins:string[], repeats:string[], foreign:string[], missing:string|null}}
 *   `missing`: the language whose list the cleaning needs and did not get. `sets` is
 *   then empty, because the copies could not be told apart and would be published as
 *   this language's sets.
 */
export function setListFor(apiCode, listOf) {
  const own = listOf(apiCode);
  const q = SET_LIST_QUIRKS[apiCode];
  const none = { copies: [], twins: [], repeats: [], foreign: [], missing: null };
  if (!q) return { sets: Array.isArray(own) ? withNames(apiCode, own) : [], ...none };
  const ref = q.copyOf ? listOf(q.copyOf) : null;
  if (q.copyOf && !Array.isArray(ref)) return { sets: [], ...none, missing: q.copyOf };
  const clean = cleanSetList(own, { copyOf: ref, twins: !!q.twins, foreign: q.foreign });
  return { ...clean, sets: withNames(apiCode, clean.sets), missing: null };
}
