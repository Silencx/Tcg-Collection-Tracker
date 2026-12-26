// =============================================================================
// tools/lib/asian-dex.mjs — which Pokémon an Asian card shows. Pure.
//
// TCGdex gives Pokédex numbers for English cards only, so for the other lists they are read
// from the card's name: Chinese and Korean names from data/species.json, Indonesian cards
// use the English ones. There is no list of Thai names. A Thai card takes the numbers of the
// card with the same set and number in Traditional Chinese or Indonesian, which is the same
// card there; the names learned that way then find the rest. Promo sets are left to the names,
// because each language numbers its own promos.
//
// On 2026-12-26 this named every Pokémon card of the five lists but 11 Traditional Chinese
// ones, which are Trainers that TCGdex files as Pokémon. The 1,016 cards that are in both
// the Traditional Chinese and the Indonesian list got the same Pokémon in both.
// =============================================================================

import { namesSpecies } from '../../js/api/match-model.js';

const NATIVE = { 'zh-Hant': 'TW', 'zh-Hans': 'SC', ko: 'KR' };
export const ASIAN = [...Object.keys(NATIVE), 'id', 'th'];

const plain = s => s.normalize('NFKC').replace(/\s/g, '');

/** [name, dex] pairs → a card name's numbers. The longest name first: 超夢 is not also 夢. */
function finder(pairs) {
  const names = pairs.filter(([n]) => n).map(([n, dex]) => [plain(n), dex]);
  names.sort((a, b) => b[0].length - a[0].length);
  return cardName => {
    let rest = plain(cardName);
    const found = new Set();
    for (const [name, dex] of names) {
      if (!rest.includes(name)) continue;
      found.add(dex);
      rest = rest.replaceAll(name, ' ');
    }
    return [...found].sort((a, b) => a - b);
  };
}

const idOf = r => `${r[0]}-${r[1]}`;
const isPromo = r => /-P$/.test(r[0]);
const RULES = /\s*(?:ex|GX|V|VMAX|VSTAR)$/i;

function thai(rows, others) {
  const known = new Map(),
    votes = new Map(); // Thai name → Map(dex → cards)
  for (const r of rows) {
    if (isPromo(r)) continue;
    const dex = others.map(m => m.get(idOf(r))).find(d => d?.length);
    if (!dex) continue;
    known.set(idOf(r), dex);
    if (dex.length > 1) continue;
    const name = r[2].replace(RULES, ''),
      seen = votes.get(name) || votes.set(name, new Map()).get(name);
    seen.set(dex[0], (seen.get(dex[0]) || 0) + 1);
  }
  // A name that was seen for two Pokémon says nothing.
  const byName = finder([...votes].filter(([, seen]) => seen.size === 1).map(([name, seen]) => [name, [...seen.keys()][0]]));
  return new Map(rows.map(r => [idOf(r), known.get(idOf(r)) || byName(r[2])]));
}

/**
 * @param {Record<string, Array[]>} lists language code → its own rows of data/cat/
 * @param {{species:Array, native:object}} species data/species.json
 * @returns {Map<string, Map<string, number[]>>} code → card id → its Pokémon's numbers; []
 *   for a card no Pokémon was found for
 */
export function asianDex(lists, species) {
  const pokemon = code => (lists[code] || []).filter(r => r[3] === 'P' || !r[3]);
  const out = new Map();
  for (const [code, badge] of Object.entries(NATIVE)) {
    const find = finder(species.species.map(([dex], i) => [species.native?.[badge]?.[i], dex]));
    out.set(code, new Map(pokemon(code).map(r => [idOf(r), find(r[2])])));
  }
  const english = name => species.species.filter(([, , n]) => namesSpecies(name, n)).map(([dex]) => dex);
  const seen = new Map(); // a name once: the rule tries a pattern for each Pokémon
  const indonesian = name => seen.get(name) || seen.set(name, english(name)).get(name);
  out.set('id', new Map(pokemon('id').map(r => [idOf(r), indonesian(r[2])])));
  out.set('th', thai(pokemon('th'), [out.get('zh-Hant'), out.get('id')]));
  return out;
}
