// =============================================================================
// api/themes-model.js — what a Master set can be made of beside Pokémon: an illustrator, a
// rarity, or a word in the card's name. DOM-free.
//
// A part is [kind, value]: ['artist', 'Yuka Morii'], ['rarity', 'Radiant Rare'],
// ['word', 'Rocket']. The first two are read from data/themes.json, the word from the
// names in the English card list. All three find English cards, so they give those and
// their European printings: no source has the illustrators of the Japanese ones.
// =============================================================================

import { foldName } from './species-model.js';

export const PART_KINDS = ['artist', 'rarity', 'word'];

/**
 * Everything a set asks for beside its Pokémon's own cards: its parts, and with cameos on also
 * ['cameo', 'Seedot'] for each of its Pokémon: the cards Seedot is in the picture of. Those are
 * never stored: they follow the set's Pokémon.
 */
export const allParts = ({ parts = [], pokes = [], cameos = false }) => [...parts, ...(cameos ? pokes.map(p => ['cameo', p]) : [])];

/** One name however it is spelled: TCGdex has "Miki Tanaka" and "MikiTanaka". */
export const foldArtist = name => foldName(name.normalize('NFKC')).replace(/[^\p{L}\p{N}]/gu, '');

/** "Team Rocket's Zapdos" → " team rocket s zapdos ", so a search for a word finds whole words only. */
const words = text =>
  ` ${foldName(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

const wordsMemo = new Map(); // every card name is asked again on each letter typed
function wordsOfName(name) {
  if (!wordsMemo.has(name)) wordsMemo.set(name, words(name));
  return wordsMemo.get(name);
}

/** Does the card's name have this word, or these words in a row? */
export function nameHasWord(name, word) {
  const w = words(word);
  return w.length > 2 && wordsOfName(name).includes(w);
}

// How an illustrator works is in no card data, so these few are by hand: only what several
// collectors' guides say of them. Yuka Morii: clay figures. Asako Ito: crochet and felt.
const STYLES = [
  { artist: 'Yuka Morii', style: 'clay figures', find: 'clay figures models handmade sculpture' },
  { artist: 'Asako Ito', style: 'crochet and felt', find: 'crochet crocheted felt wool yarn knitted plush handmade' },
];
export const styleOf = artist => STYLES.find(s => s.artist === artist)?.style || null;

/** { name: { set id: 'n n n' } } → name → Set of card ids */
const readIds = lists =>
  new Map(
    Object.entries(lists).map(([name, sets]) => [
      name,
      new Set(
        Object.entries(sets).flatMap(([set, nums]) =>
          String(nums)
            .split(' ')
            .map(n => `${set}-${n}`),
        ),
      ),
    ]),
  );

/**
 * data/cameos.json, read, or null when it is not a built file.
 * @returns {{cameo:Map<string, Set<string>>, cameoPrints:Map<string, object>}|null} Pokémon → card
 *   ids, and card id → its print variants (api/variants.js), so that showing them asks no one
 */
export function readCameos(json) {
  if (!json?.builtAt || !json.pokemon) return null;
  const cameoPrints = new Map();
  for (const [variants, sets] of json.prints || []) for (const id of readIds({ all: sets }).get('all')) cameoPrints.set(id, variants);
  return { cameo: readIds(json.pokemon), cameoPrints };
}

/** data/themes.json, read, or null when it is not a built file. */
export function readThemes(json) {
  if (!json?.builtAt || !json.artists || !json.rarities) return null;
  const artists = readIds(json.artists);
  return { artist: artists, rarity: readIds(json.rarities), artistKeys: new Map([...artists.keys()].map(n => [foldArtist(n), n])) };
}

/** The ids of an illustrator's, a rarity's or a cameo's cards; empty for one the files do not have. */
export function idsOfPart(themes, [kind, value]) {
  const name = kind === 'artist' ? themes?.artistKeys?.get(foldArtist(value)) : value;
  return themes?.[kind]?.get(name) || new Set();
}

/** Is this English card in one of the parts? @param {{id:string, name:string}} card */
export const inParts = (parts, card, themes) =>
  parts.some(part => (part[0] === 'word' ? nameHasWord(card.name, part[1]) : idsOfPart(themes, part).has(card.id)));

/**
 * The illustrators and themes a search finds.
 * @param {string} query
 * @param {object|null} themes readThemes'
 * @param {Array<{id:string, name:string}>} cards every English card once
 * @returns {{artists:Array<{part, count, style}>, themes:Array<{part, count}>}} `artists` with the
 *   ones that match by name first, then by most cards
 */
export function searchParts(query, themes, cards) {
  const q = foldName(query).trim(),
    tight = foldArtist(query);
  const none = { artists: [], themes: [] };
  if (tight.length < 2) return none;
  const starts = words(query).trimEnd();
  const artists = [...(themes?.artist || [])]
    .map(([name, ids]) => {
      const style = STYLES.find(s => s.artist === name);
      const byName = foldArtist(name).includes(tight);
      const byStyle = tight.length > 2 && !!style && ` ${style.find}`.includes(starts);
      return byName || byStyle ? { part: ['artist', name], count: ids.size, style: style?.style || null } : null;
    })
    .filter(Boolean)
    .sort((a, b) => !!b.style - !!a.style || b.count - a.count);
  const found = [...(themes?.rarity || [])]
    .filter(([name]) => words(name).includes(starts))
    .map(([name, ids]) => ({ part: ['rarity', name], count: ids.size }));
  const named = cards.filter(c => nameHasWord(c.name, query)).length;
  // The word as typed, tidied: "  rocket " becomes "Rocket".
  const word = query.trim().replace(/\s+/g, ' ');
  if (named) found.push({ part: ['word', word[0].toUpperCase() + word.slice(1)], count: named });
  return q ? { artists, themes: found } : none;
}
