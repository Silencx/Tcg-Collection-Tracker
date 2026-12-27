// =============================================================================
// tools/lib/jp-check.mjs — TCGdex's Japanese card list against ours (data/jp-cat/, from
// PokéWallet): which numbers only TCGdex has, and the override rows for the Pokémon among
// them (docs/data-source-plan.md, Phase 8). Pure; tools/jp-check.mjs reads and fetches.
//
// Only Pokémon cards become rows: the app shows Japanese cards by Pokémon, so a Trainer
// or Energy card would show nowhere. TCGdex names its cards in Japanese and our list in
// English, so a row's name is the one our list gives the same Japanese name elsewhere,
// else it is built from the species' Japanese name. A name neither way gives is reported
// and never guessed.
// =============================================================================

import { jpCardRows, jpEra, jpNumKey } from '../../js/api/jp-model.js';
import { namesSpecies } from '../../js/api/match-model.js';
import { naturalCompare } from '../../js/api/catalog-model.js';

/** TCGdex set id → our set key, where the two write no common code. */
export const SET_KEYS = Object.freeze({
  PMCG1: 'expansion-pack',
  PMCG2: 'pokemon-jungle',
  PMCG3: 'mystery-of-the-fossils',
  PMCG4: 'rocket-gang',
  PMCG5: 'leaders-stadium',
  PMCG6: 'challenge-from-the-darkness',
  neo1: 'gold-silver-to-a-new-world',
  neo2: 'crossing-the-ruins',
  neo3: 'awakening-legends',
  neo4: 'darkness-and-to-light',
  VS1: 'pokemon-vs',
  web1: 'pokemon-web',
  E1: 'base-expansion-pack',
  E2: 'the-town-on-no-map',
  E3: 'wind-from-the-sea',
  E4: 'split-earth',
  E5: 'mysterious-mountains',
  BW8a: 'spiral-force',
  SM1p: 'enhanced-expansion-pack-sun-moon',
  SM2p: 'facing-a-new-trial',
  SM3p: 'shining-legends',
  SM4p: 'gx-battle-boost',
  SM5p: 'ultra-force',
  SVLS: 'ceruledge-ex-stellar-tera-type-starter-set',
});

/** Sets PokéWallet does not list, shown from data/jp-extra.json: from TCGdex under this id, or
 *  from Limitless where it has no such set (tools/jp-limitless.mjs). `name` is ours:
 *  TCGdex has the Japanese one. `limitless` as in data/jp-cat/sets.json; `printed` is the number
 *  after the slash on its cards. */
export const EXTRA_SETS = Object.freeze({
  MC: {
    key: 'start-deck-100-battle-collection',
    name: 'Start Deck 100 Battle Collection',
    code: 'MC',
    date: '2025-12-19',
    limitless: 'MC',
    printed: 742,
  },
  MP1: {
    key: 'start-deck-100-battle-collection-corociao',
    name: 'Start Deck 100 Battle Collection CoroCiao Version',
    code: 'MP1',
    date: '2025-12-19',
    limitless: 'MP1',
    printed: 23,
  },
  MEE: { key: 'starter-set-ex-eevee-ex', name: 'Starter Set ex Eevee ex', code: 'MEE', date: '2026-07-31', limitless: 'MEE', printed: 19 },
  MEM: {
    key: 'starter-set-ex-meowscarada-ex',
    name: 'Starter Set ex Meowscarada ex',
    code: 'MEM',
    date: '2026-07-31',
    limitless: 'MEM',
    printed: 17,
  },
  MEZ: {
    key: 'starter-set-ex-zoroark-ex',
    name: 'Starter Set ex Zoroark ex',
    code: 'MEZ',
    date: '2026-07-31',
    limitless: 'MEZ',
    printed: 19,
  },
  MG: {
    key: 'special-deck-set-mega',
    name: 'Mega Feraligatr ex, Mega Dragonite ex & Mega Gengar ex Special Deck Set',
    code: 'MG',
    date: '2026-11-13',
    limitless: 'MG',
    printed: 38,
  },
});

const code = c =>
  String(c || '')
    .toLowerCase()
    .replace(/[^a-z0-9+]/g, '');

/** Our set for a TCGdex set id: by the table, else the one set with that code; or null. */
export function jpSetFor(id, sets) {
  if (SET_KEYS[id]) return sets.find(s => s.key === SET_KEYS[id]) || null;
  const hits = sets.filter(s => code(s.code) === code(id));
  return hits.length === 1 ? hits[0] : null;
}

const setIdOf = card => card.id.slice(0, card.id.lastIndexOf('-'));
// [Mega][owner の][region ]species[X or Y][suffix]
const JA_NAME = /^(メガ)?(?:(.+?)の)?(?:(アローラ|ガラル|ヒスイ|パルデア) )?(.+?)([XY])? ?(ex|EX|GX|VMAX|VSTAR|V|BREAK)?$/;
const REGIONS = { アローラ: 'Alolan', ガラル: 'Galarian', ヒスイ: 'Hisuian', パルデア: 'Paldean' };
// Owners no Pokémon in our Japanese list has yet ("Larry's Starly", English set me02.5).
const OWNERS = [['アオキ', "Larry's"]];

/**
 * A function giving a Japanese card name in English, or null.
 * @param {[string, string][]} pairs  names of the same card in both lists
 * @param {Record<string,string>} speciesJa  species' English name → Japanese (species.json)
 */
export function nameReader(pairs, speciesJa) {
  const votes = new Map();
  for (const [ja, en] of pairs) {
    if (!votes.has(ja)) votes.set(ja, new Map());
    votes.get(ja).set(en, (votes.get(ja).get(en) || 0) + 1);
  }
  // A number one list has wrong pairs two different cards, so a name needs most votes.
  const learned = new Map();
  for (const [ja, v] of votes) {
    const [[en, n]] = [...v].sort((a, b) => b[1] - a[1]);
    if (n * 2 > [...v.values()].reduce((a, b) => a + b, 0)) learned.set(ja, en);
  }
  const species = new Map(Object.entries(speciesJa).map(([en, ja]) => [ja, en]));
  const owners = new Map(OWNERS);
  for (const [ja, en] of learned) {
    const m = JA_NAME.exec(ja),
      o = /^(.+?['’]s) /.exec(en);
    if (m?.[2] && o && species.has(m[4])) owners.set(m[2], o[1]);
  }
  return ja => {
    const m = JA_NAME.exec(ja),
      spelled = m && species.get(m[4]);
    // A name seen only on a misnumbered card is another card's: it must name the species.
    if (learned.has(ja) && (!spelled || namesSpecies(learned.get(ja), spelled))) return learned.get(ja);
    if (!m || !spelled || (m[2] && !owners.has(m[2]))) return null;
    return [m[2] && owners.get(m[2]), m[1] && 'Mega', REGIONS[m[3]], spelled, m[5], m[6]].filter(Boolean).join(' ');
  };
}

/** How a set writes its numbers after the slash ("/SV-P", "/100"), when most agree; else ''. */
function numberTail(rows) {
  const n = new Map();
  for (const r of rows) {
    const t = String(r[1]).split('/')[1];
    if (t) n.set(t, (n.get(t) || 0) + 1);
  }
  const [t, hits] = [...n].sort((a, b) => b[1] - a[1])[0] || [];
  return t && hits * 2 > rows.length ? `/${t}` : '';
}

/**
 * @param {object} o
 * @param {{id,localId,name}[]} o.cards  TCGdex's /v2/ja/cards
 * @param {{key,code,name}[]} o.sets  data/jp-cat/sets.json `sets`
 * @param {Array[]} o.rows  the catalogue rows, each once
 * @param {{name,dex}[]} o.catalog  species
 * @param {Record<string,string>} o.speciesJa
 * @returns {{sets: object[], unmatched: {id,cards}[], names: {agree,differ}, english}} one
 *   entry per matched set; `english` is the nameReader it used. `pokemon` are the cards to add; `misfiled` those our list has under a
 *   neighbour's number, so adding them would show the card twice; `differ` the numbers
 *   where the two lists name another Pokémon. A set whose cards have no numbers in our
 *   list is only counted.
 */
export function compareJapanese({ cards, sets, rows, catalog, speciesJa }) {
  const mine = new Map(sets.map(s => [s.key, []]));
  for (const r of jpCardRows(rows)) mine.get(r[0])?.push(r);
  const bySet = new Map();
  for (const c of cards) {
    if (!bySet.has(setIdOf(c))) bySet.set(setIdOf(c), []);
    bySet.get(setIdOf(c)).push(c);
  }
  const matched = [],
    unmatched = [],
    pairs = [];
  for (const [id, theirs] of bySet) {
    const set = jpSetFor(id, sets);
    if (!set) {
      unmatched.push({ id, cards: theirs.length });
      continue;
    }
    const ours = new Map(mine.get(set.key).map(r => [r[4], r]));
    const numbers = [...ours.values()].filter(r => !r[4].startsWith('n-'));
    const numbered = numbers.length * 2 > ours.size;
    matched.push({ id, set, theirs, ours, numbers, numbered });
    if (!numbered) continue;
    for (const c of theirs) {
      const r = ours.get(jpNumKey(c.localId));
      if (r) pairs.push([c.name, r[2]]);
    }
  }
  const english = nameReader(pairs, speciesJa);
  const speciesIn = name => catalog.filter(p => namesSpecies(name, p.name));
  const jaNames = Object.values(speciesJa).filter(n => n.length > 1);
  const names = { agree: 0, differ: 0 };

  const out = matched.map(({ id, set, theirs, ours, numbers, numbered }) => {
    const res = {
      id,
      key: set.key,
      theirs: theirs.length,
      ours: ours.size,
      numbered,
      pokemon: [],
      unnamed: [],
      other: [],
      misfiled: [],
      onlyOurs: [],
      differ: [],
    };
    if (!numbered) return res;
    const byKey = new Map(theirs.map(c => [jpNumKey(c.localId), c]));
    // A number our list gives to two cards ("11", "11-2"): the one TCGdex does not have
    // there belongs to a neighbour.
    const doubled = new Set(numbers.filter(r => /^\d+-\d+$/.test(r[4])).map(r => r[4].split('-')[0]));
    const strays = new Set(
      numbers
        .filter(r => doubled.has(r[4].split('-')[0]))
        .filter(r => english(byKey.get(r[4].split('-')[0])?.name ?? '') !== r[2])
        .map(r => r[2]),
    );
    const tail = numberTail(numbers);
    for (const c of theirs) {
      const row = ours.get(jpNumKey(c.localId)),
        en = english(c.name);
      if (row) {
        const a = en && speciesIn(en)[0],
          b = speciesIn(row[2])[0];
        if (!a || !b) continue;
        if (a === b) names.agree++;
        else {
          names.differ++;
          res.differ.push({ number: c.localId, theirs: en, ours: row[2] });
        }
        continue;
      }
      const found = en ? speciesIn(en) : [];
      const card = { id: c.id, number: `${c.localId}${tail}`, ja: c.name, name: en, dexId: found.map(p => p.dex) };
      if (en && strays.has(en)) res.misfiled.push(card);
      else if (found.length) res.pokemon.push(card);
      else if (!en && jaNames.some(n => c.name.includes(n))) res.unnamed.push(card);
      else res.other.push(card);
    }
    res.onlyOurs = numbers.filter(r => !byKey.has(r[4])).map(r => r[1]);
    return res;
  });
  return { sets: out, unmatched, names, english };
}

/**
 * data/jp-extra.json: the sets of EXTRA_SETS, in the shapes of data/jp-cat/. Pokémon cards
 * only, for the reason above; `unnamed` are Pokémon cards with no English name and `other`
 * the Trainer and Energy cards, both left out and for the log.
 * @param {{id,localId,name}[]} cards  TCGdex's /v2/ja/cards
 * @param {(ja:string)=>string|null} english  compareJapanese's name reader
 */
export function extraSets(cards, english, { catalog, speciesJa }) {
  const jaNames = Object.values(speciesJa).filter(n => n.length > 1);
  const file = { schemaVersion: 1, source: 'tcgdex', sets: [], rows: [] },
    unnamed = [],
    other = [];
  for (const [id, set] of Object.entries(EXTRA_SETS)) {
    const mine = cards.filter(c => setIdOf(c) === id).sort((a, b) => naturalCompare(a.localId, b.localId));
    if (!mine.length) continue;
    file.sets.push({
      key: set.key,
      name: set.name,
      code: set.code,
      date: set.date,
      era: jpEra(set.code, set.date),
      limitless: set.limitless,
      sym: null,
      cards: mine.length,
    });
    for (const c of mine) {
      const en = english(c.name);
      if (en && catalog.some(p => namesSpecies(en, p.name)))
        file.rows.push([set.key, `${c.localId}/${set.printed}`, en, null, jpNumKey(c.localId, en)]);
      else (!en && jaNames.some(n => c.name.includes(n)) ? unnamed : other).push({ set: set.key, number: c.localId, ja: c.name });
    }
  }
  return { file, unnamed, other };
}

// ── what only Limitless lists (tools/jp-limitless.mjs) ────────────────────────
const NO_POKEMON = /\b(Item|Tool|Supporter|Stadium|Energy)$/;
/** The Pokémon cards of a Limitless list, with the species each names. */
const pokemonOf = (cards, catalog) =>
  cards
    .map(c => ({ ...c, found: NO_POKEMON.test(c.kind) ? [] : catalog.filter(p => namesSpecies(c.name, p.name)) }))
    .filter(c => c.found.length);

/** A whole set, in the shapes of data/jp-cat/. `id` is its name in EXTRA_SETS. */
export function limitlessSet(id, cards, catalog) {
  const { printed, ...set } = EXTRA_SETS[id];
  const row = c => {
    const number = `${c.number.padStart(3, '0')}/${String(printed).padStart(3, '0')}`;
    return [set.key, number, c.name, null, jpNumKey(number, c.name)];
  };
  return {
    set: {
      key: set.key,
      name: set.name,
      code: set.code,
      date: set.date,
      era: jpEra(set.code, set.date),
      limitless: set.limitless,
      sym: null,
      cards: cards.length,
    },
    rows: pokemonOf(cards, catalog).map(row),
  };
}

/** data/overrides.json rows for the promos of a list that are not in `have` (printed numbers). */
export function limitlessPromoRows(cards, { code: at, set, tail, have, catalog, issue }) {
  const known = new Set(have.map(n => parseInt(n, 10)));
  return pokemonOf(cards, catalog)
    .filter(c => !known.has(parseInt(c.number, 10)))
    .map(c => ({
      lang: 'ja',
      set,
      number: `${c.number.padStart(3, '0')}${tail}`,
      name: c.name,
      dexId: c.found.map(p => p.dex),
      source: `https://limitlesstcg.com/cards/jp/${at}/${c.number}`,
      issue,
    }));
}

/**
 * data/jp-extra.json with the sets of `made` in place of what it had of them. The other sets stay:
 * they are from the other source. In the order of EXTRA_SETS, so a rerun changes nothing.
 */
export function mergeExtra(was, made) {
  const keys = Object.values(EXTRA_SETS).map(s => s.key),
    mine = new Set(made.sets.map(s => s.key));
  const sets = [...(was?.sets || []).filter(s => !mine.has(s.key)), ...made.sets].sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
  const rows = [...(was?.rows || []).filter(r => !mine.has(r[0])), ...made.rows];
  return { schemaVersion: 1, source: 'tcgdex, limitless', sets, rows: sets.flatMap(s => rows.filter(r => r[0] === s.key)) };
}

/** The file's text, one row per line, so a changed card reads as one line in a diff. */
export function formatExtra({ schemaVersion, source, sets, rows }) {
  const lines = l => l.map(x => `    ${JSON.stringify(x)}`).join(',\n');
  return `{\n  "schemaVersion": ${schemaVersion},\n  "source": "${source}",\n  "sets": [\n${lines(sets)}\n  ],\n  "rows": [\n${lines(rows)}\n  ]\n}\n`;
}

/** data/overrides.json rows for the Pokémon cards only TCGdex lists. */
export function jpOverrideRows(res, issue) {
  return res.sets
    .flatMap(s =>
      s.pokemon.map(c => ({
        lang: 'ja',
        set: s.key,
        number: c.number,
        name: c.name,
        dexId: c.dexId,
        source: `https://api.tcgdex.net/v2/ja/cards/${c.id}`,
        issue,
      })),
    )
    .sort((a, b) => (a.set < b.set ? -1 : a.set > b.set ? 1 : naturalCompare(a.number, b.number)));
}
