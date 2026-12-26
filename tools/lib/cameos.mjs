// =============================================================================
// tools/lib/cameos.mjs — data/cameos.json from RotomAmiti's Cameo Pokémon Card Database: on
// which English cards a Pokémon is in the picture while the card is not named after it.
// Pure; tools/build-cameos.mjs fetches and writes.
// =============================================================================

import { foldName } from '../../js/api/species-model.js';
import { packedIds } from './themes.mjs';

/** The rows of a CSV file, quotes read. */
export function csvRows(text) {
  const rows = [[]];
  let cell = '',
    quoted = false;
  const endCell = () => {
    rows.at(-1).push(cell);
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') endCell();
    else if (c === '\n') {
      endCell();
      rows.push([]);
    } else if (c !== '\r') cell += c;
  }
  endCell();
  return rows;
}

/**
 * The cards' print variants, one entry for all cards that have the same ones.
 * @param {Map<string, object>} variantsOf card id → api/variants.js' shape
 * @returns {Array<[object, object]>} [variants, { set id → 'n n n' }], in a fixed order
 */
export function packedPrints(variantsOf) {
  const byKey = new Map();
  for (const [id, v] of variantsOf) {
    const key = JSON.stringify(v);
    (byKey.get(key) || byKey.set(key, []).get(key)).push(id);
  }
  const packed = packedIds(byKey);
  return Object.keys(packed).map(key => [JSON.parse(key), packed[key]]);
}

/**
 * One tab of the sheet. A Pokémon and a card with several rows are merged cells there, and a
 * merged cell is only in its first row here.
 * @returns {Array<{dex:number, card:string, set:string, num:string}>}
 */
export function sheetRows(text) {
  const [head, ...rows] = csvRows(text).map(r => r.map(c => c.trim()));
  if (head.slice(0, 5).join() !== 'Ndex,Cameo Pokémon,Card name,Set,#') throw new Error(`the sheet has other columns now: ${head.join()}`);
  const last = [];
  return rows
    .filter(r => r.some(Boolean))
    .map(r => {
      for (let i = 0; i < 5; i++) if (r[i]) last[i] = r[i];
      return { dex: Number(last[0]), card: last[2], set: last[3], num: last[4] };
    })
    .filter(r => Number.isInteger(r.dex) && r.dex > 0 && r.card && r.set && r.num);
}

const fold = s =>
  foldName(s)
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');

// The sheet's names for sets that have another one in data/sets.json.
const SET_NAMES = {
  'Wizards Promos': 'basep',
  'Nintendo Promos': 'np',
  'DP Promos': 'dpp',
  'HGSS Promos': 'hgssp',
  'BW Promos': 'bwp',
  'XY Promos': 'xyp',
  'SM Promos': 'smp',
  'SWSH Promos': 'swshp',
  'SV Promos': 'svp',
  'MEP Promos': 'mep',
  Expedition: 'ecard1',
  'HeartGold & SoulSilver': 'hgss1',
  'Twlight Masquerade': 'sv06',
};
const PROMO_PREFIX = { dpp: 'dp', hgssp: 'hgss', bwp: 'bw', xyp: 'xy', smp: 'sm', swshp: 'swsh' };
// Some parts of a set are a set of their own at TCGdex: "TG11" of Brilliant Stars, and the old
// cards in Celebrations.
const PARTS = { TG: ['tg'], GG: ['gg'], SV: ['sv'], '': ['cc'] };
const partSets = (set, num) => (set === 'sm115' && /^SV/.test(num) ? ['sma'] : (PARTS[/^[A-Z]*/.exec(num)[0]] || []).map(p => set + p));

const numKey = n => fold(n).replace(/(^|[a-z])0+(?=\d)/g, '$1');

// Catches a wrong number. Only the start, since "ex" and "[right]" differ, or the one in the other:
// "Power Spray" is "Team Galactic's Invention G-103 Power Spray" here.
const sameName = (a, b) => fold(a).slice(0, 4) === fold(b).slice(0, 4) || fold(a).includes(fold(b));

/**
 * @param {Array<{dex, card, set, num}>} rows sheetRows' of every tab
 * @param {object} by
 * @param {Object<string,string>} by.setNames English set id → name (data/sets.json)
 * @param {Array<{id:string, name:string}>} by.cards every English card you can own
 * @param {Map<number, string>} by.pokemon National Dex number → the app's name for it
 * @returns {{body:{builtAt:null, cards:number, pokemon:object}, otherSets:Map<string,number>,
 *   unmatched:string[]}} `otherSets`: sets we have no English list for, so not a fault: Japanese ones
 */
export function cameosBody(rows, { setNames, cards, pokemon }) {
  const byNum = new Map(cards.map(c => [`${c.id.slice(0, c.id.lastIndexOf('-'))} ${numKey(c.id.slice(c.id.lastIndexOf('-') + 1))}`, c]));
  const setIds = new Map(Object.entries(setNames).map(([id, name]) => [fold(name), id]));
  for (const [name, id] of Object.entries(SET_NAMES)) setIds.set(fold(name), id);
  const found = new Map(),
    otherSets = new Map(),
    unmatched = [];
  for (const r of rows) {
    const set = setIds.get(fold(r.set));
    if (!set) {
      otherSets.set(r.set, (otherSets.get(r.set) || 0) + 1);
      continue;
    }
    const nums = [r.num, `${PROMO_PREFIX[set] || ''}${r.num}`];
    const there = [set, ...partSets(set, r.num)].flatMap(s => nums.map(n => byNum.get(`${s} ${numKey(n)}`))).filter(Boolean);
    const card = there.find(c => sameName(c.name, r.card));
    const name = pokemon.get(r.dex);
    if (!card || !name) unmatched.push(`${r.card} · ${r.set} ${r.num}${there.length ? ` (ours is ${there[0].name})` : ''}`);
    else (found.get(name) || found.set(name, new Set()).get(name)).add(card.id);
  }
  const all = new Set([...found.values()].flatMap(ids => [...ids]));
  return { body: { builtAt: null, cards: all.size, pokemon: packedIds(found) }, otherSets, unmatched };
}
