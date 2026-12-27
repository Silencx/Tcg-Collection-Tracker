// =============================================================================
// api/added-sets.js — English sets TCGdex does not have, added by hand.
//
// Their cards are rows of data/overrides.json, which every page already reads; this is what
// data/sets.json would say about the sets. The ids are written the way TCGdex writes its own.
// Once TCGdex names a set, its answer is used and this entry can go. If it picks another id,
// keep ours until the ticks are moved: a card's tick is kept under its set's id.
//
// Left out on purpose: Battle Academy and EX Battle Stadium, which are reprints with a stamp.
// =============================================================================

/** @type {{id:string, name:string, date:string, serie:string, cards:number}[]} */
export const ADDED_SETS = [
  { id: '2026me', name: "McDonald's Collection 2026", date: '2026-11-06', serie: 'mc', cards: 15 },
  { id: 'clv', name: 'Trading Card Game Classic (Venusaur)', date: '2023-11-17', serie: 'sv', cards: 34 },
  { id: 'clc', name: 'Trading Card Game Classic (Charizard)', date: '2023-11-17', serie: 'sv', cards: 34 },
  { id: 'clb', name: 'Trading Card Game Classic (Blastoise)', date: '2023-11-17', serie: 'sv', cards: 34 },
  { id: 'tk-sm-s', name: 'SM trainer Kit (Alolan Sandslash)', date: '2018-04-06', serie: 'tk', cards: 30 },
  { id: 'tk-sm-n', name: 'SM trainer Kit (Alolan Ninetales)', date: '2018-04-06', serie: 'tk', cards: 30 },
];

/** Is this a set only we list? Not once `meta` names it. */
export const addedSet = id => ADDED_SETS.find(s => s.id === id) || null;

/**
 * Set metadata (data/sets.json, or TCGdex's live answer) with these sets in it. What `meta`
 * says itself stays; without English names it is no answer, and stays as it is.
 */
export function withAddedSets(meta) {
  if (!meta?.names?.en || !Object.keys(meta.names.en).length) return meta;
  const more = ADDED_SETS.filter(s => !meta.names.en[s.id]);
  if (!more.length) return meta;
  const from = value => Object.fromEntries(more.map(s => [s.id, value(s)]));
  return {
    ...meta,
    names: { ...meta.names, en: { ...meta.names.en, ...from(s => s.name) } },
    dates: { ...meta.dates, ...from(s => s.date) },
    counts: { ...meta.counts, ...from(s => ({ official: s.cards, total: s.cards })) },
    setSeries: { ...meta.setSeries, ...from(s => s.serie) },
  };
}
